import { randomUUID } from 'node:crypto';
import { bodyLimit } from 'hono/body-limit';
import { sha256 } from '../auth.mjs';
import { DocumentValidationError, validateDocument } from '../doc-validate.mjs';
import { isPrivateTask } from '../publication.mjs';

const validIsoDate = (s) => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

/** One name written in capitals or not, in Turkish (İş, iş) or in English (Ideas, ideas), as quick add reads it. */
const sameName = (a, b) => a.toLocaleLowerCase('tr') === b.toLocaleLowerCase('tr') || a.toLowerCase() === b.toLowerCase();

/** @param {import('hono').Hono} app */
export function taskApiRoutes(app, { db, fail, limited, syncer }) {
  function taskApiAccount(hash) {
    const token = db.apiTokens.byHash(hash);
    const user = token && db.users.byId(token.user_id);
    if (!user || user.suspended || user.must_change) return null;
    return { token, user };
  }

  app.use('/api/v1/*', async (c, next) => {
    const m = (c.req.header('authorization') || '').match(/^Bearer\s+(\S+)$/i);
    if (!m) return fail(c, 'unauthorized', 401);
    const hash = sha256(m[1]);
    const account = taskApiAccount(hash);
    if (!account) return fail(c, 'unauthorized', 401);
    const { token } = account;
    if (limited(`api-tok:${token.id}`, 60, 60_000)) return fail(c, 'too-many', 429);
    db.apiTokens.use(token.id);
    c.set('apiToken', { ...account, hash });
    await next();
  });

  app.post('/api/v1/tasks', async (c, next) => {
    if (c.get('apiToken').token.scope !== 'capture') return fail(c, 'forbidden', 403);
    await next();
  }, bodyLimit({ maxSize: 16 * 1024, onError: (c) => fail(c, 'too-large', 413) }), async (c) => {
    const { token, user, hash } = c.get('apiToken');
    let b;
    try { b = await c.req.json(); } catch { return fail(c, 'invalid-json', 400); }
    if (!b || typeof b !== 'object' || Array.isArray(b) || Object.hasOwn(b, 'createdAt')) return fail(c, 'invalid', 400);
    if (typeof b.text !== 'string') return fail(c, 'text', 400);
    const text = b.text.trim();
    if (!text || text.length > 500) return fail(c, 'text', 400);
    let listName = '';
    if (b.list !== undefined && b.list !== null) {
      if (typeof b.list !== 'string') return fail(c, 'list', 400);
      listName = b.list.trim();
      if (listName.length > 80) return fail(c, 'list', 400);
    }
    let due;
    if (b.due !== undefined && b.due !== null && b.due !== '') {
      if (!validIsoDate(b.due)) return fail(c, 'due', 400);
      due = b.due;
    }
    let priority;
    if (b.priority !== undefined && b.priority !== null) {
      if (![1, 5, 9].includes(b.priority)) return fail(c, 'priority', 400);
      priority = b.priority;
    }
    let tags;
    if (b.tags !== undefined && b.tags !== null) {
      if (!Array.isArray(b.tags) || b.tags.length > 20) return fail(c, 'tags', 400);
      tags = [];
      for (const raw of b.tags) {
        if (typeof raw !== 'string') return fail(c, 'tags', 400);
        const tag = raw.trim();
        if (!tag || tag.length > 40) return fail(c, 'tags', 400);
        if (!tags.includes(tag)) tags.push(tag);
      }
    }
    const id = randomUUID();
    for (let attempt = 0; attempt < 3; attempt++) {
      const currentDoc = db.docs.get(user.id, 'inbox');
      const doc = currentDoc?.value && typeof currentDoc.value === 'object' ? structuredClone(currentDoc.value) : { items: [] };
      if (!Array.isArray(doc.items)) doc.items = [];
      let listId;
      if (listName && listName.toLowerCase() !== 'inbox') {
        if (!Array.isArray(doc.lists)) doc.lists = [];
        const existing = doc.lists.find((l) => l.id === listName || sameName(l.name, listName));
        if (existing) listId = existing.id;
        else { listId = randomUUID(); doc.lists.push({ id: listId, name: listName }); }
      }
      const item = { id, text, done: false, created: new Date().toISOString() };
      if (listId) item.list = listId;
      if (due) item.due = due;
      if (priority !== undefined) item.priority = priority;
      if (tags?.length) item.tags = tags;
      doc.items.push(item);
      let validated;
      try { validated = validateDocument('inbox', doc, currentDoc?.fmt ?? 1); }
      catch (e) { if (e instanceof DocumentValidationError) return fail(c, 'invalid-document', e.status); throw e; }
      const res = db.docs.put(user.id, 'inbox', validated.value, currentDoc?.version ?? 0, validated.fmt, () => {
        const current = taskApiAccount(hash);
        return current?.token.id === token.id && current.user.id === user.id && current.token.scope === 'capture';
      });
      if (res.unauthorized) return fail(c, 'unauthorized', 401);
      if (!res.conflict) { syncer.schedule(user.id); return c.json({ id }, 201); }
    }
    return fail(c, 'conflict', 409);
  });

  app.get('/api/v1/tasks', (c) => {
    const { token, user } = c.get('apiToken');
    if (token.scope !== 'read') return fail(c, 'forbidden', 403);
    const listFilter = (c.req.query('list') || '').trim();
    const dueFilter = (c.req.query('due') || '').trim();
    if (dueFilter && !validIsoDate(dueFilter)) return fail(c, 'due', 400);
    const doc = db.docs.get(user.id, 'inbox')?.value;
    const lists = Array.isArray(doc?.lists) ? doc.lists : [];
    const listNameById = new Map(lists.map((l) => [l.id, l.name]));
    const rawItems = Array.isArray(doc?.items) ? doc.items : [];
    const tasks = [];
    for (const t of rawItems) {
      if (t.done || t.cancelled) continue;
      const resolvedList = t.list ? (listNameById.get(t.list) ?? t.list) : null;
      if (listFilter) {
        const lf = listFilter.toLowerCase();
        const matchesList = lf === 'inbox' ? !t.list : (t.list === listFilter || (resolvedList && sameName(resolvedList, listFilter)));
        if (!matchesList) continue;
      }
      if (dueFilter && t.due !== dueFilter) continue;
      const privateTask = isPrivateTask(t);
      tasks.push({
        id: t.id,
        text: privateTask ? 'Private task' : t.text,
        list: resolvedList,
        due: t.due ?? null,
        priority: t.priority ?? null,
        tags: !privateTask && Array.isArray(t.tags) ? t.tags : [],
        done: false,
      });
    }
    return c.json({ tasks });
  });
}
