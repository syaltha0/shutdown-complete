import { foldSearch as normalize } from './search-text.mjs';
export { normalize };

// What each printable ASCII character may be written as before folding ("s": s S ş Ş ś …). Only the code points below
// the CJK blocks fold to ASCII.
let spellings;
function spellingsOf() {
  if (spellings) return spellings;
  spellings = new Map();
  for (let code = 0x20; code < 0x3000; code++) {
    const written = String.fromCharCode(code), read = normalize(written);
    if (read.length === 1 && read >= ' ' && read <= '~') spellings.set(read, (spellings.get(read) ?? '') + `\\u{${code.toString(16)}}`);
  }
  return spellings;
}
/** A test for text that is not folded yet, or null for a term that stored JSON writes differently. It says the same as folding and looking. */
export function termPattern(term) {
  if (!/^[!#-[\]-~]+$/.test(term)) return null;
  const letters = spellingsOf();
  return new RegExp([...term].map((c) => `[${letters.get(c)}]`).join('\\p{M}*'), 'u');
}

function firstHit(folded, terms) {
  let first = Infinity;
  for (const term of terms) {
    const at = folded.indexOf(term);
    if (at < 0) return -1;
    first = Math.min(first, at);
  }
  return first;
}

export function snippet(text, terms) {
  return excerpt(text, firstHit(normalize(text), terms));
}

function excerpt(text, hit) {
  if (/^[\x00-\x7f]*$/.test(text)) {
    const start = Math.max(0, hit - 30), end = start + 80;
    return (start ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '');
  }
  // Fold chunks to locate the original code point without a locale conversion
  // per character of a long note. Only the last chunk needs a precise walk.
  const chars = [...text];
  let offset = 0, index = 0;
  const size = 512;
  while (index + size <= chars.length && offset < hit) {
    const length = normalize(chars.slice(index, index + size).join('')).length;
    if (offset + length >= hit) break;
    index += size;
    offset += length;
  }
  while (index < chars.length && offset < hit) offset += normalize(chars[index++]).length;
  const start = Math.max(0, index - 30), end = Math.min(chars.length, start + 80);
  return (start ? '…' : '') + chars.slice(start, end).join('') + (end < chars.length ? '…' : '');
}
/** Search only an account's documents and its current team memberships. */
export function search(db, user, query, limit = 50) {
  const foldedQuery = normalize(query).trim();
  if (foldedQuery.length < 2) return [];
  const terms = foldedQuery.split(/\s+/);
  const results = [];
  // Folding every text is most of the work, so only what holds the terms is folded, and only documents that do are parsed.
  const patterns = terms.map(termPattern).filter(Boolean);
  const holds = text => patterns.every(pattern => pattern.test(text));
  const personal = db.docs.all(user, (key, json) => key === 'settings' || holds(json)).filter(d => !d.key.startsWith('team:'));
  const features = personal.find(d => d.key === 'settings')?.value?.features;
  const docs = [...personal, ...db.teams.of(user).filter(t => db.teams.role(t.id, user)).map(t => db.teams.doc(t.id)).filter(Boolean)];
  for (const { key, value: v } of docs) {
    if (!v) continue;
    const [scale, id] = key.split(':'), dated = /^(day|week|month|quarter|year)$/.test(scale);
    const href = dated ? `/${scale}/${id}` : key === 'inbox' ? '/tasks' : '/countdown';
    const add = (kind, title, body = '', url = href, date = dated ? id : undefined) => {
      const text = [title, body].filter(Boolean).join(' · ');
      if (!text || !holds(text)) return;
      if (patterns.length < terms.length && firstHit(normalize(text), terms) < 0) return;
      results.push({ key, kind, date, title: title || body.slice(0, 80), text, href: url });
    };
    const items = (list, kind, url = href) => { for (const x of list ?? []) { add(kind, x.text, [x.notes, x.waitingNote, x.review].filter(Boolean).join(' '), url, dated ? id : x.due || x.created?.slice(0, 10)); items(x.steps, kind, url); } };
    if (dated) {
      if (v.notes) add(scale === 'day' ? 'day-note' : 'note', '', v.notes);
      items(v.tasks, 'task'); items(v.items, 'goal'); items(v.goals, 'goal'); items(v.priorities, 'goal'); items(v.todos, 'goal');
      // a redrawn day has the blocks it carried over in every version: each is found once
      const seen = new Set();
      for (const c of v.columns ?? []) for (const b of c.blocks ?? []) {
        const words = JSON.stringify([b.label, b.note ?? '']);
        if (!seen.has(words)) { seen.add(words); add('block', b.label, b.note); }
      }
      for (const d of v.dates ?? []) add('goal', d.text, '', href, d.date);
      if (v.experiment) add('note', '', v.experiment);
      for (const field of ['good', 'change']) if (v[field]) add('note', '', v[field]);
    }
    if (key === 'inbox') { for (const t of v.items ?? []) items([t], 'inbox', t.id ? `/tasks/all?task=${encodeURIComponent(t.id)}` : href); for (const l of v.lists ?? []) add('list', l.name, '', `/tasks/${encodeURIComponent(l.id)}`); }
    if (key === 'settings') {
      for (const c of v.countdowns ?? []) add('countdown', c.name, '', '/countdown', c.date);
      for (const e of v.exams ?? []) add('exam', e.name, [e.subject, ...(e.topics ?? [])].filter(Boolean).join(' '), '/countdown', e.date);
    }
    if (key === 'courses' && features?.grades === true && Array.isArray(v.courses)) {
      for (const course of v.courses) {
        if (typeof course?.id !== 'string' || !course.id) continue;
        const url = `/grades?course=${encodeURIComponent(course.id)}`;
        if (typeof course.name === 'string') add('grades', course.name, '', url);
        if (Array.isArray(course.parts)) for (const part of course.parts) {
          if (typeof part?.name === 'string') add('grades', part.name, '', url);
        }
      }
    }
    if (key === 'routines' && features?.routines === true && Array.isArray(v.routines)) {
      for (const routine of v.routines) {
        if (typeof routine?.name === 'string') add('routines', routine.name, '', '/routines');
        if (Array.isArray(routine?.steps)) for (const step of routine.steps) {
          if (typeof step?.text === 'string') add('routines', step.text, '', '/routines');
        }
      }
    }
    if (key === 'bills' && features?.bills === true && Array.isArray(v.items)) {
      for (const bill of v.items) {
        if (!bill) continue;
        add('bills', typeof bill.name === 'string' ? bill.name : '', typeof bill.note === 'string' ? bill.note : '', '/bills');
      }
    }
    const boards = (list, base) => { for (const b of list ?? []) for (const l of b.lists ?? []) for (const c of l.cards ?? []) add('card', c.title, c.description, `${base}/${encodeURIComponent(b.id)}/${encodeURIComponent(c.id)}`, c.due || c.created?.slice(0, 10)); };
    if (key === 'boards') { for (const p of v.projects ?? []) boards(p.boards, `/project/${encodeURIComponent(p.id)}`); for (const b of v.boards ?? []) boards([b], '/board'); }
    if (scale === 'team') boards(v.boards, `/team/${id}`);
  }
  const sortDate = d => { if (!d) return ''; if (/^\d{4}-W/.test(d)) { const [y,w] = d.split('-W').map(Number), jan = new Date(Date.UTC(y,0,4)); jan.setUTCDate(jan.getUTCDate() - (jan.getUTCDay()+6)%7 + (w-1)*7); return jan.toISOString().slice(0,10); } return d.replace(/-Q([1-4])$/, (_,q) => `-${String((Number(q)-1)*3+1).padStart(2,'0')}`).padEnd(10, '-01'); };
  const rank = result => (result.rank ??= sortDate(result.date));
  return results.sort((a,b) => rank(b).localeCompare(rank(a)) || a.key.localeCompare(b.key))
    .slice(0, Math.max(1, Math.min(100, Number(limit) || 50)))
    .map(({ key, kind, date, title, text, href }) => ({
      key, kind, ...(date ? { date } : {}), title, snippet: snippet(text, terms), href,
    }));
}
