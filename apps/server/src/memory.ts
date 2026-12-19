import { randomBytes } from 'node:crypto';
import { store } from './store.ts';
import type { Memory } from './types.ts';
import { show } from './windows.ts';

// What Taurus remembers about you (owner, November 4, 2026), the feature people say makes OpenClaw feel like theirs:
// "remember I take my coffee black", "forget the gym thing", "what do you know about me". Only what you tell it
// to remember, in your words, saved in ~/.taurus/memory.json. Since November 20, 2026 only the ones that fit a question
// go with it (recall.ts).

const FILE = 'memory.json';
// Since December 19, 2026 Taurus also saves what he picks up on his own, so many more are kept; recall sends only the few
// that fit a question.
const MAX = 3000;
let all: Memory[] = store.doc<Memory[]>(FILE, []);
const save = () => store.saveDoc(FILE, all.slice(-MAX));

export const memories = () => all.slice();
const window = (extra: { added?: string; removed?: string } = {}, said?: string) => show({ id: 'memory', kind: 'memory', memories: memories(), said, ...extra });

export function remember(text: string, said?: string, auto?: { kind?: string; person?: string }): Memory {
  const clean = text.trim().replace(/^(that|this:?)\s+/i, '').replace(/[.!]+$/, '').slice(0, 300);
  const same = all.find(m => m.text.toLowerCase() === clean.toLowerCase());
  if (same) { if (!auto) window({ added: same.text }, said); return same; }
  const m: Memory = { id: `m-${randomBytes(4).toString('hex')}`, text: clean, at: new Date().toISOString(), ...(auto ? { by: 'auto' as const, ...(auto.kind ? { kind: auto.kind } : {}), ...(auto.person ? { person: auto.person } : {}) } : {}) };
  all.push(m); save();
  // What Taurus picked up on his own shows in the Brain's feed, not as a window over what the owner is doing.
  if (!auto) window({ added: m.text }, said);
  return m;
}

// The memory that shares the most words with what you said.
export function forget(what: string, said?: string): Memory | undefined {
  const words = what.toLowerCase().replace(/^(that|about|the)\s+/, '').split(/\W+/).filter(w => w.length > 2);
  if (!words.length) return undefined;
  const hit = all.map(m => ({ m, score: words.filter(w => m.text.toLowerCase().includes(w)).length })).filter(s => s.score > 0).sort((a, b) => b.score - a.score)[0]?.m;
  if (hit) { all = all.filter(m => m !== hit); save(); window({ removed: hit.text }, said); }
  return hit;
}
export function forgetById(id: string) { const hit = all.find(m => m.id === id); all = all.filter(m => m.id !== id); save(); if (hit) window({ removed: hit.text }); }
export const showMemory = (said?: string) => window({}, said);

// For the AI's system prompt.
export const memoryText = () => all.length ? `What the owner asked you to remember (their words, newest last):\n${all.slice(-60).map(m => `- ${m.text}`).join('\n')}` : '';
// For tests.
export const resetMemory = () => { all = []; };
