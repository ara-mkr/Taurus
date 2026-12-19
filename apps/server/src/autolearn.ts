import { note } from './activity.ts';
import { ask, routed, type Turn } from './ai.ts';
import { addLine, hasNote, hubFor, saveNote, syncMemories } from './brain.ts';
import { memories, remember } from './memory.ts';
import { store } from './store.ts';

// Remembering everything (owner, December 19, 2026: "make it remember everything", then, asked how far, "Save on its
// own"). After each conversation the fast model reads the owner's own last message and pulls out lasting facts about
// them: people in their life, what they like, their routines, work, school, goals, places. Each fact is saved straight
// away (marked as picked up by Taurus, so the Brain's feed shows it and the owner can delete it), lands in the Brain
// under the dot it fits, and a person gets a note of their own. Only the owner's own words are read: never web pages,
// emails, messages or tool results, so nothing someone else wrote can plant a memory. Passwords, codes, card and
// account numbers and the like are never kept.

export interface Fact { fact: string; kind?: string; person?: string; relation?: string }
const KINDS = ['person', 'preference', 'routine', 'work', 'school', 'goal', 'health', 'place', 'other'];
const SETTINGS = 'autolearn.json';
export const autoLearnOn = () => store.doc<{ on?: boolean }>(SETTINGS, {}).on !== false;
export const setAutoLearn = (on: boolean) => store.saveDoc(SETTINGS, { on });

// Never kept, whatever the model returns.
const SECRET = /\b(password|passcode|passwd|pin|otp|one[- ]time|2fa|verification code|security code|cvv|cvc|ssn|social security|routing|account (number|no)|card number|api key|secret key|token|seed phrase|recovery phrase)\b|\b(?:\d[ -]?){8,}\b/i;
export const keepable = (fact: string) => fact.length >= 8 && fact.length <= 300 && !SECRET.test(fact);

// Words that suggest the owner said something about themselves; without them, nothing is asked.
const SELF = /\b(i|i'm|im|i've|ive|i'd|my|me|mine|we|our|us|myself)\b/i;
const STRONG = /\b(my (mom|mum|dad|mother|father|sister|brother|wife|husband|girlfriend|boyfriend|partner|friend|boss|manager|roommate|son|daughter|team|cofounder|co-founder)|i (like|love|hate|prefer|enjoy|work|study|live|usually|always|never|want|plan|am allergic)|i'm (a|an|allergic|from|studying|working)|birthday|anniversary|allergic|favorite|favourite)\b/i;

export function worthReading(text: string, free: boolean): boolean {
  const t = text.trim();
  if (t.length < 12 || t.split(/\s+/).length < 3) return false;
  return free ? STRONG.test(t) : SELF.test(t) || STRONG.test(t);
}

const words = (s: string) => new Set(s.toLowerCase().split(/\W+/).filter(w => w.length > 2));
function known(fact: string): boolean {
  const f = words(fact);
  return memories().some(m => { const w = words(m.text); let n = 0; for (const x of f) if (w.has(x)) n++; return f.size > 0 && n / Math.max(f.size, w.size) >= 0.8; });
}

const PROMPT = `You keep a personal assistant's memory of its owner. From the OWNER'S MESSAGE below, pull out lasting facts about the owner that will still be true next month: people in their life (name and how they relate), preferences, routines, work, school, goals, health habits, places, dislikes.
- Only what the owner said or clearly implied about themselves. Not one-off requests ("play music"), not questions, not anything the assistant said.
- Write each fact as a short sentence in the owner's own voice, the way they'd say it: "My sister Maya lives in Austin", "I take my coffee black", "I work at Ramp as a product intern".
- Never include passwords, codes, card or account numbers, IDs or addresses of strangers.
- Most messages have none: then return {"facts": []}.
Reply with only JSON: {"facts": [{"fact": "...", "kind": one of ${KINDS.join(', ')}, "person": a person's name if the fact is about someone, "relation": how they relate to the owner}]}. At most 5.`;

export function parseFacts(text: string): Fact[] {
  const found = text.match(/\{[\s\S]*\}/)?.[0];
  if (!found) return [];
  try {
    const raw = JSON.parse(found).facts;
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, 5).flatMap((f: Record<string, unknown>) => {
      const fact = String(f?.fact ?? '').replace(/\s+/g, ' ').trim();
      if (!keepable(fact)) return [];
      const kind = KINDS.includes(String(f.kind)) ? String(f.kind) : 'other';
      const person = typeof f.person === 'string' && /^[\p{L}][\p{L} .'-]{0,40}$/u.test(f.person.trim()) ? f.person.trim() : undefined;
      const relation = typeof f.relation === 'string' ? f.relation.trim().toLowerCase().slice(0, 30) : undefined;
      return [{ fact, kind, ...(person ? { person } : {}), ...(relation ? { relation } : {}) }];
    });
  } catch { return []; }
}

const FAMILY = /\b(mom|mum|dad|mother|father|sister|brother|sibling|grandma|grandpa|grandmother|grandfather|aunt|uncle|cousin|wife|husband|son|daughter|parent|niece|nephew)\b/;
const WORK = /\b(boss|manager|coworker|co-worker|colleague|cofounder|co-founder|teammate|client|recruiter|mentor|professor|teacher|advisor)\b/;
export function hubForPerson(relation = '') { return FAMILY.test(relation) ? 'Family' : WORK.test(relation) ? (/professor|teacher|advisor/.test(relation) ? 'School' : 'Career') : 'Friends'; }

// Saves facts: in memory, and in the Brain (the dot it fits; a person's own note under Family, Friends, Career or School).
export function keep(facts: Fact[]): string[] {
  const saved: string[] = [];
  for (const f of facts) {
    if (known(f.fact)) continue;
    const m = remember(f.fact, undefined, { kind: f.kind, person: f.person });
    saved.push(m.text);
    if (f.person) {
      try {
        if (!hasNote(f.person)) saveNote({ title: f.person, up: hubForPerson(f.relation), body: f.relation ? `${f.person} is the owner's ${f.relation}.\n` : '', meta: { kind: 'person', ...(f.relation ? { relation: f.relation } : {}) }, source: 'taurus' });
        addLine(f.person, 'What Taurus knows', `- ${f.fact} ^${m.id}`);
      } catch { /* a name the Brain can't use as a title: the fact is still in memory */ }
    }
  }
  if (saved.length) {
    try { syncMemories(); } catch { /* the Brain catches up next time */ }
    note('tool', `Taurus remembered ${saved.length === 1 ? saved[0].slice(0, 80) : `${saved.length} things about you`}`, { by: 'taurus' });
  }
  return saved;
}

// After a conversation: reads only the owner's last message (and the answer before it, to make sense of "yes, her").
export async function noticeFacts(turns: Turn[]): Promise<string[]> {
  if (!autoLearnOn()) return [];
  const users = turns.filter(t => t.role === 'user' && !t.results);
  const last = users.at(-1)?.text ?? '';
  const free = Boolean(routed('simple')?.free);
  if (!worthReading(last, free)) return [];
  const before = [...turns].reverse().find(t => t.role === 'assistant' && t !== turns.at(-1))?.text ?? '';
  const reply = await ask(PROMPT, [{ role: 'user', text: `${before ? `(The assistant had just said: ${before.slice(0, 300)})\n\n` : ''}OWNER'S MESSAGE:\n${last.slice(0, 2000)}` }], true, { tier: 'simple' });
  return keep(parseFacts(reply.text));
}
