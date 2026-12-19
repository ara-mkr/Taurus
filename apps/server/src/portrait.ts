import { note } from './activity.ts';
import { ask } from './ai.ts';
import { prefs } from './boards.ts';
import { notes } from './brain.ts';
import { lessonsText } from './learn.ts';
import { memories } from './memory.ts';
import { coreText } from './recall.ts';
import { store } from './store.ts';

// The portrait (owner, December 19, 2026: "make the second brain part rlly good so thr agenmt can read u like a book
// like a real assistent"). From everything Taurus has learned (memories, the Brain's notes, core memory, the lessons
// from drafts the owner edited) the AI writes a short book about the owner: who they are, their people, their work,
// how their days go, what they care about and how they like to be helped, with the traits it sees and the evidence for
// each, and the questions it still has. Only what was learned is used; an empty chapter says Taurus doesn't know yet.
// readMe, a few lines on how to treat the owner, goes with every question so Taurus answers like someone who knows them.
// Rebuilt when enough new facts came in, at most every hour, and on request. Saved in ~/.taurus/portrait.json.

export interface Chapter { id: string; title: string; text: string }
export interface Portrait {
  at: string; facts: number;
  headline: string; chapters: Chapter[];
  traits: { trait: string; evidence: string }[];
  people: { name: string; relation: string; note: string }[];
  gaps: string[]; readMe: string;
}
const FILE = 'portrait.json';
const CHAPTERS: [string, string][] = [['who', 'Who you are'], ['people', 'Your people'], ['work', 'What you’re building'], ['days', 'How your days go'], ['cares', 'What you care about'], ['help', 'How you like to be helped']];
export const portrait = () => store.doc<Portrait | null>(FILE, null);
const REBUILD_AFTER = 8, MIN_GAP = 3_600_000;
let building: Promise<Portrait | null> | undefined;

// What the AI reads to write the portrait: the owner's own facts first, then the Brain.
export function sources(): string {
  const m = memories().slice(-400).map(x => `- ${x.text}${x.by === 'auto' ? ' (picked up)' : ''}`).join('\n');
  const vault = notes().filter(n => !n.hub || n.body.trim()).map(n => `## ${n.title}${n.up ? ` (under ${n.up})` : ''}\n${n.body.replace(/\s*\^m-[a-f0-9]+/g, '').trim().slice(0, 1200)}`).join('\n\n');
  const profile = prefs().profile;
  return [
    profile?.name ? `Name: ${profile.name}` : '',
    coreText(),
    m ? `Memories:\n${m}` : '',
    vault ? `Brain notes:\n${vault.slice(0, 40_000)}` : '',
    lessonsText(),
  ].filter(Boolean).join('\n\n');
}

const PROMPT = `You write the portrait a personal assistant keeps of its owner, from what it has learned (below). Write to the owner, in the second person ("You..."), warm, specific and plain, like a sharp friend who has been paying attention. Use only what the material says or clearly implies; never invent names, jobs, places or habits. Where nothing is known, the chapter's text is "".
Reply with only JSON:
{"headline": one sentence that sums the owner up,
 "chapters": [${CHAPTERS.map(([id]) => `{"id": "${id}", "text": two to four sentences}`).join(', ')}],
 "traits": [{"trait": two or three words, "evidence": what it's based on, in a few words}] (up to 8),
 "people": [{"name", "relation", "note": one line}] (everyone named, up to 24),
 "gaps": [questions the assistant would most like to ask to know the owner better] (up to 5),
 "readMe": up to 600 characters of instructions to the assistant on how to treat this owner: tone, what to lead with, what to avoid}`;

export function parsePortrait(text: string, facts: number): Portrait | null {
  const found = text.match(/\{[\s\S]*\}/)?.[0];
  if (!found) return null;
  try {
    const j = JSON.parse(found);
    const s = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
    const byId = new Map<string, string>((Array.isArray(j.chapters) ? j.chapters : []).map((c: { id?: string; text?: string }) => [String(c?.id), s(c?.text, 900)]));
    return {
      at: new Date().toISOString(), facts,
      headline: s(j.headline, 240),
      chapters: CHAPTERS.map(([id, title]) => ({ id, title, text: byId.get(id) ?? '' })),
      traits: (Array.isArray(j.traits) ? j.traits : []).slice(0, 8).map((t: { trait?: string; evidence?: string }) => ({ trait: s(t?.trait, 40), evidence: s(t?.evidence, 160) })).filter((t: { trait: string }) => t.trait),
      people: (Array.isArray(j.people) ? j.people : []).slice(0, 24).map((p: { name?: string; relation?: string; note?: string }) => ({ name: s(p?.name, 60), relation: s(p?.relation, 40), note: s(p?.note, 200) })).filter((p: { name: string }) => p.name),
      gaps: (Array.isArray(j.gaps) ? j.gaps : []).slice(0, 5).map((g: unknown) => s(g, 200)).filter(Boolean),
      readMe: s(j.readMe, 600),
    };
  } catch { return null; }
}

export async function buildPortrait(): Promise<Portrait | null> {
  if (building) return building;
  building = (async () => {
    const material = sources();
    const facts = memories().length;
    if (material.length < 40) return null;
    const reply = await ask(PROMPT, [{ role: 'user', text: material }], false, { tier: 'medium' });
    const p = parsePortrait(reply.text, facts);
    if (p) { store.saveDoc(FILE, p); note('tool', 'Taurus updated his picture of you', { by: 'taurus' }); }
    return p;
  })().finally(() => { building = undefined; });
  return building;
}

// After new facts: rebuilt once enough came in since the last portrait, at most every hour.
export function portraitDue(now = Date.now()): boolean {
  const p = portrait();
  const facts = memories().length;
  if (!p) return facts >= 3;
  return facts - p.facts >= REBUILD_AFTER && now - Date.parse(p.at) > MIN_GAP;
}

// For the AI's instructions on every question.
export function portraitText(): string {
  const p = portrait();
  if (!p?.readMe && !p?.headline) return '';
  return `How to read the owner (Taurus's portrait of them, from what he has learned)\n${p.headline}${p.readMe ? `\n${p.readMe}` : ''}`;
}
