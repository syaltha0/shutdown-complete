// Keeping the task lists in step with a Nextcloud (or any CalDAV server): each list is a calendar of tasks there, and
// every few minutes (and soon after a change here) both sides are compared with what they were at the last sync:
// a change on one side is copied to the other, a task made or deleted on one side is made or deleted on the other.
// When both changed the same task, this planner's version wins. The app password for the Nextcloud is kept encrypted
// with a key of this server's own.
// Its calendars of events are shown beside the plan (read only, asked for by the days on screen), and the time blocks
// are kept in a calendar of their own there, both ways (plansync.mjs).
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { DEFAULT_LIST, findUid, listOf, parseTodo, regainRepeats, removeUid, resources, stepIcs, taskIcs, upsert } from './vtodo.mjs';
import { planningDay, dayStartOf } from './planday.mjs';
import { TINT_HEX, nearestTint, unxml } from './caldav.mjs';
import { guardedFetch } from './safefetch.mjs';
import { newSyncRun, countSyncOperation, finishSyncRun } from './sync-log.mjs';
import { privateAllowed } from './calendar.mjs';
import { PLAN_SLUG, syncPlan } from './plansync.mjs';

const MAX_REPLY = 16 * 1024 * 1024; // what another server may answer with, at most
const TIMEOUT = 15_000, EVERY = 15 * 60_000, SOON = 15_000;
// The text of the first <name>…</name>. The patterns are bounded: a reply made of endless opening tags must not make this slow.
export const xmlTag = (block, name) => {
  const open = new RegExp(`<(?:[\\w-]+:)?${name}\\b[^>]{0,300}>`).exec(block);
  if (!open) return null;
  const from = open.index + open[0].length, close = new RegExp(`</(?:[\\w-]+:)?${name}>`, 'g');
  close.lastIndex = from;
  const end = close.exec(block);
  return end ? unxml(block.slice(from, end.index).trim()) : null;
};
const tag = xmlTag;
/** An address with its escapes read, all but those of characters that would change where it points (# ? % /). */
const readable = (href) => href.split(/(%(?:23|3f|25|2f))/i).map((x, i) => { if (i % 2) return x; try { return decodeURIComponent(x); } catch { return x; } }).join('');
/** The responses of a multistatus, each with its address and its (found) properties' raw text. */
const responses = (xml) => String(xml).split(/<(?:[\w-]+:)?response[\s>]/).slice(1).map((r) => {
  const ok = r.split(/<(?:[\w-]+:)?propstat[\s>]/).slice(1).filter((p) => /HTTP\/1\.\d 2\d\d/.test(tag(p, 'status') ?? 'HTTP/1.1 200')).join('');
  return { href: readable(tag(r, 'href') ?? ''), props: ok || r };
});
// Nextcloud answers for a calendar with nothing in it with one self-closed element, which is whole.
const EMPTY_LISTING = /^\s*(?:<\?xml[^>]{0,200}\?>\s*)?<(?:[\w-]+:)?multistatus\b[^<>]{0,2000}\/>\s*$/;
/**
 * A listing decides what was deleted on the other side, so it only counts when it is whole: an error page, an empty
 * answer, one cut off on the way or one the server limited (507) would otherwise read as "everything is gone".
 */
function listing(r, what) {
  const all = r.status === 207 && (/<\/(?:[\w-]+:)?multistatus>\s*$/.test(r.text) || EMPTY_LISTING.test(r.text)) ? responses(r.text) : null;
  const limited = all && String(r.text).split(/<(?:[\w-]+:)?response[\s>]/).slice(1).some((x) => /HTTP\/1\.\d 507/.test(tag(x.replace(/<(?:[\w-]+:)?propstat[\s>][\s\S]*?<\/(?:[\w-]+:)?propstat>/g, ''), 'status') ?? ''));
  if (!all || limited) throw Object.assign(new Error(`${what} ${r.status}`), { code: 'report', status: r.status });
  return all;
}
/** One address however it is escaped. */
const plainPath = (href) => { const { pathname } = new URL(href); try { return decodeURIComponent(pathname); } catch { return pathname; } };
const isPlan = (href) => slug(href).replace(/-\d$/, '') === PLAN_SLUG;
const byUid = (doc, list) => new Map([...resources(doc, list).values()].map(r => [r.uid, r]));

// A completion can advance a repeating task. Check only the object just imported,
// even when its local filename differs from the UID or it became a subtask.
function importedIcs(doc, list, uid) {
  const at = findUid(doc, uid);
  if (!at || listOf(at.task) !== list) return null;
  return at.step ? stepIcs(at.step, at.task) : taskIcs(at.task);
}
const escapeXml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const slug = (s) => String(s).replace(/\/+$/, '').split('/').pop().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'list';

export function davSync({ db, feedProblem, log = () => {}, onDays = () => {} }) {
  // ---- the stored password, encrypted ----
  const key = Buffer.from(db.meta.get('dav_key') || (() => { const k = randomBytes(32).toString('hex'); db.meta.set('dav_key', k); return k; })(), 'hex');
  const seal = (s) => { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv); const d = Buffer.concat([c.update(s, 'utf8'), c.final()]); return [iv, c.getAuthTag(), d].map((b) => b.toString('base64')).join('.'); };
  const open = (s) => { const [iv, t, d] = s.split('.').map((b) => Buffer.from(b, 'base64')); const c = createDecipheriv('aes-256-gcm', key, iv); c.setAuthTag(t); return Buffer.concat([c.update(d), c.final()]).toString('utf8'); };

  // ---- talking to the other server ----
  /** A request to the other server, following redirects (each address checked like a linked calendar's). */
  async function call(link, method, url, body, headers = {}) {
    let at = url;
    for (let hop = 0; hop < 4; hop++) {
      if (new URL(at).origin !== new URL(link.url).origin) throw Object.assign(new Error('url'), { code: 'url' });
      const problem = await feedProblem(at, link.mayPrivate);
      if (problem) throw Object.assign(new Error(problem), { code: problem });
      let res;
      try {
        const host = new URL(at).hostname.replace(/^\[|\]$/g, '');
        res = await guardedFetch(at, { method, body, timeoutMs: TIMEOUT, maxBytes: MAX_REPLY, allowPrivate: !!link.mayPrivate || privateAllowed(host),
          headers: { authorization: link.auth, 'user-agent': 'ShutdownComplete-sync/1', ...(body ? { 'content-type': 'application/xml; charset=utf-8' } : {}), ...headers } });
      } catch (e) { throw Object.assign(new Error(e.code === 'private' ? 'private' : 'unreachable'), { code: e.code === 'private' ? 'private' : 'unreachable' }); }
      if (res.status >= 300 && res.status < 400 && res.headers.location) { const next = new URL(res.headers.location, at); if (next.origin !== new URL(link.url).origin) throw Object.assign(new Error('url'), { code: 'url' }); at = next.href; continue; }
      if (res.status === 401 || res.status === 403 && method === 'PROPFIND') throw Object.assign(new Error('auth'), { code: 'auth', status: res.status });
      if (['PUT', 'DELETE'].includes(method) && res.status >= 300) throw Object.assign(new Error(res.status === 412 ? 'conflict' : 'failed'), { code: res.status === 412 ? 'conflict' : 'failed', status: res.status });
      return { status: res.status, etag: res.headers.etag ?? null, text: res.body.toString('utf8'), url: at };
    }
    throw Object.assign(new Error('unreachable'), { code: 'unreachable' });
  }
  const propfind = (link, url, depth, props) => call(link, 'PROPFIND', url, `<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:cs="http://calendarserver.org/ns/" xmlns:ic="http://apple.com/ns/ical/"><d:prop>${props}</d:prop></d:propfind>`, { depth: String(depth) });

  /** Where the account's calendars are: tried at the address given, its /.well-known/caldav and Nextcloud's /remote.php/dav. */
  async function discover(link) {
    const root = link.url.replace(/\/+$/, '');
    for (const at of [`${root}/`, `${new URL(root).origin}/.well-known/caldav`, `${new URL(root).origin}/remote.php/dav/`]) {
      let r;
      try { r = await propfind(link, at, 0, '<d:current-user-principal/><c:calendar-home-set/>'); } catch (e) { if (e.code === 'auth') throw e; continue; }
      if (r.status !== 207) continue;
      let home = tag(responses(r.text)[0]?.props ?? '', 'calendar-home-set');
      const principal = tag(responses(r.text)[0]?.props ?? '', 'current-user-principal');
      if (!home && principal) {
        const p = await propfind(link, new URL(tag(principal, 'href') ?? principal, r.url).href, 0, '<c:calendar-home-set/>');
        home = tag(responses(p.text)[0]?.props ?? '', 'calendar-home-set');
      }
      if (home) return new URL(tag(home, 'href') ?? home, r.url).href;
    }
    throw Object.assign(new Error('no-caldav'), { code: 'no-caldav' });
  }

  /** The other side's calendars, each with whether it takes tasks and events. */
  async function calendars(link, home) {
    const r = await propfind(link, home, 1, '<d:resourcetype/><d:displayname/><c:supported-calendar-component-set/><ic:calendar-color/>');
    // a calendar, not the account's scheduling in/outbox
    const isCalendar = (x) => /:calendar\b|<calendar\b/.test(tag(x.props, 'resourcetype') ?? '');
    const all = listing(r, 'calendars');
    // the answer names at least the place that was asked about
    if (!all.length) throw Object.assign(new Error('calendars empty'), { code: 'report', status: r.status });
    return all.filter(isCalendar)
      .map((x) => ({ href: new URL(x.href, home).href, name: tag(x.props, 'displayname') || slug(x.href), color: nearestTint(tag(x.props, 'calendar-color')),
        // one that says nothing of what it takes is one of tasks, as before; the blocks' own never is
        tasks: !isPlan(x.href) && (!/<(?:[\w-]+:)?comp\b/.test(x.props) || /name=["']VTODO["']/i.test(x.props)), events: /name=["']VEVENT["']/i.test(x.props) }));
  }

  /** A new calendar there. A deleted one keeps its address while it waits in Nextcloud's bin, so the next free one is taken. */
  async function makeCalendar(link, home, name, title, component, color) {
    for (let n = 1; n < 10; n++) {
      const href = `${home.replace(/\/?$/, '/')}${name}${n > 1 ? `-${n}` : ''}/`;
      const made = await call(link, 'MKCALENDAR', href, `<?xml version="1.0"?><c:mkcalendar xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:ic="http://apple.com/ns/ical/"><d:set><d:prop><d:displayname>${escapeXml(title)}</d:displayname><c:supported-calendar-component-set><c:comp name="${component}"/></c:supported-calendar-component-set>${color ? `<ic:calendar-color>${TINT_HEX[color]}</ic:calendar-color>` : ''}</d:prop></d:set></c:mkcalendar>`);
      if (made.status < 300) return href;
      if (made.status !== 405) break;
    }
    throw Object.assign(new Error('mkcalendar'), { code: 'mkcalendar' });
  }

  /** Deletes a task there. One that is gone already (some servers take a moved task out of its old list themselves) is as good as deleted. */
  async function remove(link, href, etag) {
    try { await call(link, 'DELETE', href, undefined, etag ? { 'if-match': etag } : {}); } catch (e) { if (e.status !== 404 && e.status !== 410) throw e; }
  }

  /** Gives a calendar there another name; false when it may not be (a calendar shared by someone else). */
  async function rename(link, href, name) {
    const r = await call(link, 'PROPPATCH', href, `<?xml version="1.0"?><d:propertyupdate xmlns:d="DAV:"><d:set><d:prop><d:displayname>${escapeXml(name)}</d:displayname></d:prop></d:set></d:propertyupdate>`);
    return r.status < 300 && !/HTTP\/1\.\d [45]\d\d/.test(r.text);
  }

  /** A calendar's tasks: uid -> {href, etag, ics, parent}, and the addresses it listed without a readable task. */
  async function tasksOf(link, href) {
    const r = await call(link, 'REPORT', href, '<?xml version="1.0"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VTODO"/></c:comp-filter></c:filter></c:calendar-query>', { depth: '1' });
    const out = new Map(), unread = new Set();
    for (const x of listing(r, `report ${href}`)) {
      const ics = tag(x.props, 'calendar-data');
      const v = ics && parseTodo(ics);
      const at = new URL(x.href, href).href;
      if (v) out.set(v.uid, { href: at, etag: tag(x.props, 'getetag'), ics, parent: v.parent });
      else unread.add(plainPath(at));
    }
    return { there: out, unread };
  }

  /** A calendar's events that touch a stretch of time: [{href, etag, ics}], and the addresses listed without their text. */
  async function eventsOf(link, href, from, to) {
    const at = (t) => t.replace(/[-:]/g, '');
    const r = await call(link, 'REPORT', href, `<?xml version="1.0"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${at(from)}" end="${at(to)}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`, { depth: '1' });
    const there = [], unread = new Set();
    for (const x of listing(r, `events ${href}`)) {
      const ics = tag(x.props, 'calendar-data'), full = new URL(x.href, href).href;
      if (ics && /BEGIN:VEVENT/i.test(ics)) there.push({ href: full, etag: tag(x.props, 'getetag'), ics }); else unread.add(plainPath(full));
    }
    return { there, unread: (h) => unread.has(plainPath(h)) };
  }

  // ---- the events beside the plan ----
  const linkOf = (row, user) => { const password = open(row.secret); return { password, link: { url: row.url, auth: `Basic ${Buffer.from(`${row.username}:${password}`).toString('base64')}`, mayPrivate: !!user.is_admin } }; };
  const isShown = (state, cal) => !!state.options?.events && !state.options.hidden?.includes(cal.href);
  const listed = (state) => (state.calendars ?? []).filter((x) => !isPlan(x.href)).map((x) => ({ ...x, id: `nc-${slug(x.href)}`, shown: isShown(state, x) }));
  const seen = new Map(), FRESH = 5 * 60_000; // `user|calendar|from|to` -> { at, p }
  const forgetEvents = (userId) => { for (const k of seen.keys()) if (k.startsWith(`${userId}|`)) seen.delete(k); };
  /** The shown calendars' events around some days, as calendar text: [{ id, name, ics } or { id, name, error }]. */
  async function eventsBetween(userId, from, to) {
    const row = db.davLinks.get(userId), user = db.users.byId(userId);
    const cals = row && user ? listed(row.state).filter((x) => x.shown).slice(0, 20) : [];
    if (!cals.length) return [];
    const { link } = linkOf(row, user);
    const day = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 19) + 'Z';
    return Promise.all(cals.map(async ({ id, name, href }) => {
      const key = `${userId}|${href}|${from}|${to}`;
      let hit = seen.get(key);
      if (!hit || Date.now() - hit.at > FRESH) {
        hit = { at: Date.now(), p: eventsOf(link, href, day(from, -1), day(to, 2)).then((r) => r.there.map((x) => x.ics).join('\n')) };
        seen.set(key, hit);
        if (seen.size > 300) seen.delete(seen.keys().next().value);
        hit.p.catch(() => { if (seen.get(key) === hit) seen.delete(key); });
      }
      try { return { id, name, ics: await hit.p }; } catch (e) { return { id, name, error: e.code || 'unreachable' }; }
    }));
  }

  // ---- one account's sync ----
  const runs = new Map(), timers = new Map();
  const inboxName = (u) => (u.lang === 'tr' ? 'Gelen kutusu' : 'Inbox');

  /** One sync at a time per account: a second one asked for meanwhile runs after it. */
  function sync(userId) {
    const p = (runs.get(userId) ?? Promise.resolve()).then(() => syncNow(userId));
    runs.set(userId, p);
    return p.finally(() => { if (runs.get(userId) === p) runs.delete(userId); });
  }
  async function syncNow(userId) {
    const row = db.davLinks.get(userId), user = db.users.byId(userId);
    if (!row || !user) return null;
    const run = newSyncRun(), started = Date.now();
    let current = null, title = '', password = '';
    const initialDoc = db.docs.get(userId, 'inbox')?.value;
    run.lists = [{ id: DEFAULT_LIST, name: inboxName(user) }, ...(initialDoc?.lists ?? [])].map(l => ({ id: l.id, name: l.name, received: 0, sent: 0, deleted: 0, skipped: 0 }));
    const state = { cals: {}, items: {}, ignored: [], ...row.state };
    // Only acknowledged remote writes may survive a failed inbox commit. Pulled
    // tasks must be compared again until their local document is actually saved.
    let checkpoint = structuredClone(state);
    // what the person chose while this ran must not be undone by saving it
    const choices = () => { const now = db.davLinks.get(userId)?.state; return { published: now?.published, options: now?.options }; };
    try {
      const opened = linkOf(row, user), { link } = opened;
      password = opened.password;
      const home = state.home ?? await discover(link);
      state.home = home;
      const cur = db.docs.get(userId, 'inbox') ?? { value: null, version: 0 };
      let doc = regainRepeats(cur.value ?? { items: [] });
      const today = planningDay(new Date(), dayStartOf(db.docs.get(userId, 'settings')?.value));

      // lists <-> calendars
      const everything = await calendars(link, home), remote = everything.filter((x) => x.tasks), gone = new Set();
      state.calendars = checkpoint.calendars = everything.filter((x) => x.events).map(({ href, name }) => ({ href, name }));
      const lists = () => [{ id: DEFAULT_LIST, name: inboxName(user) }, ...(doc.lists ?? [])];
      for (const [id, href] of Object.entries(state.cals)) {
        if (!lists().some((l) => l.id === id)) {
          // a list deleted here: its calendar goes too if this planner made it, else it is left alone from now on
          if (remote.some((r) => r.href === href)) {
            if (slug(href).startsWith('sc-')) { await call(link, 'DELETE', href); gone.add(href);
              const deleted = Object.values(state.items).filter(item => item.list === id).length;
              run.lists.push({ id, name: id, received: 0, sent: 0, deleted, skipped: 0 });
            } else state.ignored.push(href);
          }
          delete state.cals[id];
          for (const [u, s] of Object.entries(state.items)) if (s.list === id) delete state.items[u];
        } else if (!remote.some((r) => r.href === href)) {
          // its calendar deleted there: the list goes here too (the first list stays and is made there again)
          if (id !== DEFAULT_LIST) {
            const summary = run.lists.find(l => l.id === id);
            if (summary) summary.deleted += resources(doc, id).size;
          }
          if (id !== DEFAULT_LIST) doc = { ...doc, lists: (doc.lists ?? []).filter((l) => l.id !== id), items: doc.items.filter((t) => listOf(t) !== id) };
          delete state.cals[id];
          for (const [u, s] of Object.entries(state.items)) if (s.list === id) delete state.items[u];
        }
      }
      for (const r of remote) {
        if (Object.values(state.cals).includes(r.href) || state.ignored.includes(r.href) || gone.has(r.href)) continue;
        const given = slug(r.href).startsWith('sc-') ? slug(r.href).slice(3) : null;
        const own = given && !lists().some((l) => l.id === given) ? given.replace(/-\d$/, '') : given;
        if (own && lists().some((l) => l.id === own) && !state.cals[own]) { state.cals[own] = r.href; continue; }
        // a calendar of tasks made there: a list here
        let id = slug(r.href);
        while (lists().some((l) => l.id === id)) id = `${id}-2`;
        doc = { ...doc, lists: [...(doc.lists ?? []), { id, name: r.name.slice(0, 60), ...(r.color ? { color: r.color } : {}) }] };
        state.cals[id] = r.href;
      }
      // a list takes the colour its calendar is given there; one chosen here since then stays until the calendar's changes.
      // Lists taken before their colours were known were left grey or without one: those are caught up once.
      const tints = { ...state.tints };
      for (const r of remote) {
        const id = Object.keys(state.cals).find((k) => state.cals[k] === r.href), list = id && doc.lists?.find((l) => l.id === id);
        if (!list || !r.color) continue;
        const first = !tints[id];
        if (list.color !== r.color && (first ? !list.color || list.color === 'grey' : tints[id] !== r.color)) doc = { ...doc, lists: doc.lists.map((l) => (l.id === id ? { ...l, color: r.color } : l)) };
        tints[id] = r.color;
      }
      state.tints = tints;
      // names go both ways, each side compared with what it was called at the last sync; when both changed, this one wins.
      // The first time only what they are called is noted, so linking renames nothing.
      const names = {};
      for (const [id, href] of Object.entries(state.cals)) {
        const r = remote.find((x) => x.href === href), list = doc.lists?.find((l) => l.id === id), was = state.names?.[id];
        if (!r || !list) continue;
        names[id] = { here: list.name, there: r.name };
        if (!was) continue;
        if (list.name !== was.here && list.name !== r.name) { if (await rename(link, href, list.name)) names[id].there = list.name; }
        else if (r.name !== was.there && r.name !== list.name) {
          names[id].here = r.name.slice(0, 60);
          doc = { ...doc, lists: doc.lists.map((l) => (l.id === id ? { ...l, name: names[id].here } : l)) };
        }
      }
      state.names = names;
      for (const l of lists()) {
        if (state.cals[l.id]) continue;
        const href = await makeCalendar(link, home, `sc-${l.id}`, l.name, 'VTODO', l.color);
        state.cals[l.id] = href;
      }

      // tasks, list by list
      const localLists = new Set([{ id: DEFAULT_LIST }, ...(cur.value?.lists ?? [])].map(l => l.id));
      checkpoint.home = home;
      checkpoint.cals = Object.fromEntries(Object.entries(state.cals).filter(([id]) => localLists.has(id)));
      checkpoint.ignored = [...state.ignored];
      for (const l of lists()) if (!run.lists.some(x => x.id === l.id)) run.lists.push({ id: l.id, name: l.name, received: 0, sent: 0, deleted: 0, skipped: 0 });
      // Every list is read before anything is compared: a task that changed lists is in the wrong place in one of them,
      // and read list by list it would pass for one deleted here and made there.
      const held = new Map();
      for (const [listId, href] of Object.entries(state.cals)) {
        current = run.lists.find(l => l.id === listId); title = '';
        held.set(listId, await tasksOf(link, href));
      }
      const listHere = (uid) => { const at = findUid(doc, uid); return at && listOf(at.task); };
      // Moved there: it goes to that list here, and is compared with it below as any other. One moved here as well stays
      // where it was put here, and is taken from its new place there.
      for (const [uid, s] of Object.entries(state.items)) {
        const was = held.get(s.list);
        if (!was || was.there.has(uid) || was.unread.has(plainPath(s.href)) || !listHere(uid)) continue;
        const now = [...held].find(([, h]) => h.there.has(uid));
        if (!now) continue;
        const [listId, h] = now;
        state.items[uid] = { ...s, list: listId, href: h.there.get(uid).href };
        if (s.from) state.items[uid].from = s.from.filter((l) => l !== listId);
        if (listHere(uid) === s.list) doc = { ...doc, items: doc.items.map((x) => { if (x.id !== uid) return x; const { list: _, ...rest } = x; return listId === DEFAULT_LIST ? rest : { ...rest, list: listId }; }) };
      }
      // What is known of a task after a step. Until it is taken out of the calendars it was moved from (`from`), which is
      // done last, they are remembered: a sync broken off in between must not leave it in two places.
      const known = (uid, item) => {
        const was = state.items[uid], from = [...new Set([...(was?.from ?? []), ...(was ? [was.list] : [])])].filter((l) => l !== item.list && held.get(l)?.there.has(uid));
        return { ...item, ...(from.length ? { from } : {}) };
      };
      for (const [listId, href] of Object.entries(state.cals)) {
        current = run.lists.find(l => l.id === listId); title = '';
        const { there, unread } = held.get(listId);
        const before = doc;
        const here = byUid(doc, listId);
        const uids = new Set([...there.keys(), ...here.keys(), ...Object.entries(state.items).filter(([, s]) => s.list === listId).map(([u]) => u)]);
        const pulls = [];
        for (const uid of uids) {
          const last = state.items[uid], s = last?.list === listId ? last : undefined, L = here.get(uid), R = there.get(uid);
          // listed there but not handed over this time: it is not deleted, so it waits for the next sync
          if (!R && s && unread.has(plainPath(s.href))) { countSyncOperation(current, 'skipped'); continue; }
          const lChanged = !s || !L || L.etag !== s.hash, rChanged = !s || !R || R.etag !== s.etag;
          if (!lChanged && !rChanged) { countSyncOperation(current, 'skipped'); continue; }
          title = parseTodo(L?.ics ?? R?.ics ?? '')?.text ?? '';
          if (L && R) {
            // one moved back to a calendar that still holds it is this planner's to say, as any other move
            if (s ? rChanged && !lChanged : !(last && held.get(last.list)?.there.has(uid))) pulls.push(R);
            else {
              const put = await call(link, 'PUT', R.href, L.ics, { 'content-type': 'text/calendar; charset=utf-8', ...(R.etag ? { 'if-match': R.etag } : {}) });
              countSyncOperation(current, 'sent');
              state.items[uid] = known(uid, { list: listId, href: R.href, etag: put.status < 300 ? put.etag : null, hash: L.etag });
              checkpoint.items[uid] = { ...state.items[uid] };
            }
          } else if (L) {
            if (s && !lChanged) { doc = removeUid(doc, uid); countSyncOperation(current, 'deleted'); delete state.items[uid]; continue; } // deleted there
            const at = `${href.replace(/\/?$/, '/')}${encodeURIComponent(uid)}.ics`;
            const put = await call(link, 'PUT', at, L.ics, { 'content-type': 'text/calendar; charset=utf-8', 'if-none-match': '*' });
            countSyncOperation(current, 'sent');
            state.items[uid] = known(uid, { list: listId, href: at, etag: put.status < 300 ? put.etag : null, hash: L.etag });
            checkpoint.items[uid] = { ...state.items[uid] };
          } else if (R) {
            const elsewhere = listHere(uid);
            // moved away here: it is sent to its new calendar first, and taken out of this one at the end
            if (last?.from?.includes(listId) || (s && elsewhere && elsewhere !== listId)) continue;
            // one task in two calendars there: it stays with the list it is in here
            if (elsewhere && elsewhere !== listId && held.get(elsewhere)?.there.has(uid)) { countSyncOperation(current, 'skipped'); continue; }
            if (s && !rChanged) { await remove(link, R.href, R.etag); countSyncOperation(current, 'deleted'); delete state.items[uid]; delete checkpoint.items[uid]; continue; } // deleted here
            pulls.push(R);
          } else if (s) delete state.items[uid];
        }
        // tasks before their subtasks
        pulls.sort((a, b) => (a.parent ? 1 : 0) - (b.parent ? 1 : 0));
        for (const R of pulls) {
          const v = parseTodo(R.ics);
          title = v.text;
          doc = upsert(doc, listId, `${v.uid}.ics`, R.ics, today).doc;
          countSyncOperation(current, 'received');
          let etag = R.etag;
          const rolled = v.done && importedIcs(doc, listId, v.uid);
          const next = rolled && parseTodo(rolled);
          if (next && (!next.done || next.due !== v.due)) {
            const put = await call(link, 'PUT', R.href, rolled, { 'content-type': 'text/calendar; charset=utf-8', ...(R.etag ? { 'if-match': R.etag } : {}) });
            countSyncOperation(current, 'sent');
            etag = put.etag;
          }
          state.items[v.uid] = known(v.uid, { list: listId, href: R.href, etag, hash: null });
        }
        // what each task reads as here now, for the next comparison
        const after = doc === before ? here : byUid(doc, listId);
        for (const [u, s] of Object.entries(state.items)) if (s.list === listId && after.has(u)) s.hash = after.get(u).etag;
      }
      for (const [uid, s] of Object.entries(state.items)) {
        for (const l of s.from ?? []) {
          const old = held.get(l)?.there.get(uid);
          if (old) await remove(link, old.href);
        }
        delete s.from; delete checkpoint.items[uid]?.from;
      }

      if (JSON.stringify(doc) !== JSON.stringify(cur.value ?? { items: [] })) {
        const res = db.docs.put(userId, 'inbox', doc, cur.version);
        if (res.conflict) {
          Object.assign(checkpoint, choices());
          db.davLinks.saveState(userId, checkpoint, 'busy');
          run.error = 'busy'; schedule(userId); return { ok: false, error: 'busy' };
        } // changed meanwhile: again soon
      }
      Object.assign(state, choices());
      db.davLinks.saveState(userId, state, null);
      checkpoint = state;

      // the time blocks, once the tasks are safely saved
      forgetEvents(userId);
      if (state.options?.plan) {
        const l = { id: PLAN_SLUG, name: planName(user), received: 0, sent: 0, deleted: 0, skipped: 0 };
        run.lists.push(l); current = l; title = '';
        let at = (everything.find((x) => x.href === state.plan?.href) ?? everything.find((x) => isPlan(x.href)))?.href;
        if (state.plan?.href && at !== state.plan.href) {
          // its calendar was deleted there: the blocks stay here and are no longer sent
          delete state.plan; setOptions(userId, { plan: false });
        } else {
          if (!at) {
            at = await makeCalendar(link, home, PLAN_SLUG, l.name, 'VEVENT');
          }
          state.plan = { items: {}, ...state.plan, href: at };
          const changed = await syncPlan({ db, userId, plan: state.plan, tz: state.options.timezone || serverZone(), events: (from, to) => eventsOf(link, at, from, to),
            call: (...a) => call(link, ...a), count: (what) => countSyncOperation(l, what), onTitle: (t) => { title = t; } });
          if (changed) onDays(userId);
        }
        Object.assign(state, choices());
        db.davLinks.saveState(userId, state, null);
      }
      run.ok = true;
      return { ok: true };
    } catch (e) {
      run.error = e.code || 'failed';
      run.errors.push({ listId: current?.id ?? null, title, status: Number.isInteger(e.status) ? e.status : null, reason: run.error });
      log(`sync ${userId}: ${e.code || 'failed'}`);
      Object.assign(checkpoint, choices());
      db.davLinks.saveState(userId, checkpoint, e.code || 'failed');
      return { ok: false, error: e.code || 'failed' };
    } finally {
      const latest = db.davLinks.get(userId);
      if (latest) db.davLinks.saveState(userId, { ...latest.state, history: finishSyncRun(latest.state.history, run, Date.now() - started, [password, row.username]) }, latest.last_error);
    }
  }

  const planName = (u) => (u.lang === 'tr' ? 'Zaman blokları' : 'Time blocks');
  const validZone = (tz) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return typeof tz === 'string'; } catch { return false; } };
  const serverZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  function setOptions(userId, patch) {
    const l = db.davLinks.get(userId);
    if (l) db.davLinks.saveState(userId, { ...l.state, options: { ...l.state.options, ...patch } }, l.last_error);
  }

  /** A sync soon (after a change here), several changes in a row making one. */
  function schedule(userId, what = 'tasks') {
    const link = db.davLinks.get(userId);
    if (!link || (what === 'days' && !link.state.options?.plan)) return;
    clearTimeout(timers.get(userId));
    timers.set(userId, setTimeout(() => { timers.delete(userId); sync(userId); }, SOON).unref());
  }
  setInterval(() => { for (const u of db.davLinks.users()) sync(u); }, EVERY).unref();

  return {
    sync, schedule, eventsBetween, forgetEvents,
    /** Whether any of the linked server's calendars is shown, so the screens know to ask for events. */
    shows: (userId) => { const l = db.davLinks.get(userId); return !!l && listed(l.state).some((x) => x.shown); },
    /** Linked after checking that the address answers and the password works. */
    async connect(userId, { url, username, password, timezone }, mayPrivate) {
      let u;
      try { u = new URL(String(url).trim()); } catch { return { error: 'url' }; }
      if (!['http:', 'https:'].includes(u.protocol)) return { error: 'url' };
      const link = { url: u.href, auth: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`, mayPrivate };
      try { await discover(link); } catch (e) { return { error: e.code || 'unreachable' }; }
      db.davLinks.set(userId, u.href, String(username), seal(String(password)));
      if (validZone(timezone)) setOptions(userId, { timezone });
      const result = await sync(userId);
      // a server that keeps events: they are shown, and the time blocks go there too (in the background, there may be many)
      if (result?.ok && db.davLinks.get(userId)?.state.calendars?.length) { setOptions(userId, { events: true, hidden: [], plan: true }); void sync(userId); }
      return { ok: true, result };
    },
    /** Which calendars are shown, whether the time blocks are synced, and the zone their hours are in. */
    choose(userId, { id, shown, plan, timezone }) {
      const l = db.davLinks.get(userId);
      if (!l) return false;
      const patch = validZone(timezone) ? { timezone } : {};
      if (typeof plan === 'boolean') patch.plan = plan;
      if (id !== undefined) {
        const cals = listed(l.state), cal = cals.find((x) => x.id === id);
        if (!cal || typeof shown !== 'boolean') return false;
        patch.events = true;
        patch.hidden = cals.filter((x) => (x.id === id ? !shown : !x.shown)).map((x) => x.href);
        forgetEvents(userId);
      }
      setOptions(userId, patch);
      if (patch.plan) void sync(userId);
      return true;
    },
    status(userId) {
      const l = db.davLinks.get(userId);
      const doc = db.docs.get(userId, 'inbox')?.value;
      return l ? { history: l.state.history ?? [], url: l.url, username: l.username, lastSync: l.last_sync, error: l.last_error, lists: Object.keys(l.state.cals ?? {}).length,
        plan: !!l.state.options?.plan, calendars: listed(l.state).map(({ id, name, shown }) => ({ id, name, shown })),
        routes: Object.keys(l.state.cals ?? {}).map(id => ({ id, name: doc?.lists?.find(x => x.id === id)?.name ?? inboxName(db.users.byId(userId)), published: l.state.published?.[id] === true })) } : null;
    },
    publish(userId, id, enabled) {
      const l = db.davLinks.get(userId);
      if (!l?.state.cals?.[id]) return false;
      db.davLinks.saveState(userId, { ...l.state, published: { ...l.state.published, [id]: enabled } }, l.last_error);
      return true;
    },
    disconnect: (userId) => { forgetEvents(userId); clearTimeout(timers.get(userId)); db.davLinks.remove(userId); },
  };
}
