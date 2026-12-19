import { randomBytes } from 'node:crypto';
import { prefs } from './boards.ts';
import { send } from './ring.ts';
import { store } from './store.ts';

// The to-do list (owner, December 19, 2026: "it will giveu a morning brief read emails checks that shit sees ur calender
// sees messages sent and givesu a todo"). The morning brief adds what the day asks of the owner, Taurus adds what he
// notices in a conversation, and the owner adds and ticks off their own. Saved in ~/.taurus/todos.json.

export interface Todo { id: string; text: string; why?: string; due?: string; done: boolean; doneAt?: string; by: 'brief' | 'taurus' | 'you'; source?: string; at: string }
const FILE = 'todos.json';
// The to-dos the Home widget kept in the board settings before December 19, 2026 move here once.
let moved = false;
function list(): Todo[] {
  const have = store.doc<Todo[] | null>(FILE, null);
  if (have) return have;
  if (moved) return [];
  moved = true;
  const old = prefs().todos ?? [];
  const carried: Todo[] = old.filter(t => t?.text?.trim()).map(t => ({ id: `t-${randomBytes(4).toString('hex')}`, text: t.text.trim().slice(0, 200), done: Boolean(t.done), ...(t.done ? { doneAt: t.at } : {}), by: 'you' as const, at: t.at || new Date().toISOString() }));
  store.saveDoc(FILE, carried);
  return carried;
}
const words = (s: string) => new Set(s.toLowerCase().split(/\W+/).filter(w => w.length > 2));
function same(a: string, b: string) { const x = words(a), y = words(b); if (!x.size || !y.size) return false; let n = 0; for (const w of x) if (y.has(w)) n++; return n / Math.min(x.size, y.size) >= 0.75; }

function save(all: Todo[]) {
  // Done ones older than a week fall off.
  const weekAgo = Date.now() - 7 * 86_400_000;
  const kept = all.filter(t => !t.done || Date.parse(t.doneAt ?? t.at) > weekAgo).slice(-300);
  store.saveDoc(FILE, kept);
  send('todos', open());
  return kept;
}
export const todos = () => list();
export const open = () => list().filter(t => !t.done);

export function addTodo(input: { text: string; why?: string; due?: string; by?: Todo['by']; source?: string }): Todo {
  const text = String(input.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!text) throw new Error('Say what to do.');
  const all = list();
  const dup = all.find(t => !t.done && same(t.text, text));
  if (dup) return dup;
  const t: Todo = { id: `t-${randomBytes(4).toString('hex')}`, text, done: false, by: input.by ?? 'you', at: new Date().toISOString(),
    ...(input.why ? { why: String(input.why).slice(0, 200) } : {}), ...(input.due ? { due: String(input.due).slice(0, 40) } : {}), ...(input.source ? { source: String(input.source).slice(0, 60) } : {}) };
  save([...all, t]);
  return t;
}
export function setDone(id: string, done = true) { save(list().map(t => t.id === id ? { ...t, done, ...(done ? { doneAt: new Date().toISOString() } : { doneAt: undefined }) } : t)); }
export function removeTodo(id: string) { save(list().filter(t => t.id !== id)); }
// "I did the dentist one": the open to-do that shares the most words.
export function doneByWords(what: string): Todo | undefined {
  const w = words(what);
  const hit = open().map(t => ({ t, n: [...words(t.text)].filter(x => w.has(x)).length })).filter(x => x.n > 0).sort((a, b) => b.n - a.n)[0]?.t;
  if (hit) setDone(hit.id);
  return hit;
}

export const todoToolLines = `- todo {"do": "add" with "text" (and "why", "due" like "today" or "Friday"), "list", or "done" with "text" (words from it)}: the owner's to-do list, which the morning brief fills too. Add one when the owner says they need to do something, or when a job leaves them a step only they can take.`;
