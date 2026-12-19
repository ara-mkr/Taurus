import { note } from './activity.ts';
import { ask } from './ai.ts';
import { saveSkill, skills } from './skills.ts';

// Skills Taurus writes himself (owner, December 19, 2026: "bridge the gap" with agents that write their own skills).
// After a job of three or more steps that worked, the fast model is shown what was asked and the steps that ran, and
// asked whether it's a kind of job that will come again. If so it writes the skill: when to use it and the steps, in
// general terms with nothing personal or one-off in it. A new skill waits switched off, marked as Taurus's, until the
// owner keeps it on the Skills page; a skill Taurus wrote before is improved in place instead. Skills are words only:
// they can't add tools or widen what Taurus may do, and actions still wait for approval.

export interface JobStep { name: string; args: Record<string, unknown>; ok: boolean }
export interface Job { asked: string; trace: JobStep[]; answer: string; proposals: number }

const MIN_STEPS = 3;
let lastAt = 0;
const words = (s: string) => new Set(s.toLowerCase().split(/\W+/).filter(w => w.length > 3));
const overlap = (a: string, b: string) => { const x = words(a), y = words(b); if (!x.size || !y.size) return 0; let n = 0; for (const w of x) if (y.has(w)) n++; return n / Math.min(x.size, y.size); };

// Whether a job is worth learning from at all, before any AI is asked.
export function worthLearning(job: Job): boolean {
  const okSteps = job.trace.filter(s => s.ok).length;
  if (job.trace.length < MIN_STEPS || okSteps < 2) return false;
  // Ended on failures, or Taurus said it couldn't: nothing to learn.
  if (job.trace.slice(-2).every(s => !s.ok)) return false;
  if (/\b(couldn’t|could not|can’t|cannot|stopped|blocked)\b/i.test(job.answer.slice(0, 200))) return false;
  return true;
}

export function stepsText(trace: JobStep[]) {
  return trace.map((s, i) => `${i + 1}. ${s.name} ${JSON.stringify(s.args).slice(0, 240)} → ${s.ok ? 'worked' : 'failed'}`).join('\n');
}

const PROMPT = `You turn a job an assistant just finished into a reusable skill for next time.
Reply with only JSON: {"worth": true or false, "name": short name, "when": one line saying which requests this fits, "steps": ["step", ...]}.
- worth is false for one-off jobs, chit-chat, or jobs too simple to need steps.
- Steps say which tools to use in which order and what to check, using the tool names shown, in general terms.
- Leave out anything personal or one-off: no names, addresses, numbers, dates or message text from this job.
- Keep the steps that worked; say how to avoid the ones that failed.`;

export async function learnSkill(job: Job, now = Date.now()): Promise<{ id: string; name: string; updated: boolean } | undefined> {
  if (!worthLearning(job) || now - lastAt < 60_000) return undefined;
  lastAt = now;
  const reply = await ask(PROMPT, [{ role: 'user', text: `Asked: ${job.asked.slice(0, 600)}\n\nSteps:\n${stepsText(job.trace).slice(0, 6000)}\n\nAnswer given: ${job.answer.slice(0, 400)}` }], true, { tier: 'simple' });
  const found = reply.text.match(/\{[\s\S]*\}/)?.[0];
  if (!found) return undefined;
  let s: { worth?: boolean; name?: string; when?: string; steps?: unknown[] };
  try { s = JSON.parse(found); } catch { return undefined; }
  if (!s.worth || !s.name || !Array.isArray(s.steps) || s.steps.length < 2) return undefined;
  const instructions = `${s.steps.map((x, i) => `${i + 1}. ${String(x).slice(0, 400)}`).join('\n')}`;
  const name = String(s.name).slice(0, 80);
  const when = String(s.when ?? '').slice(0, 240);
  // Taurus's own skill for the same kind of job is improved in place; an owner's skill is never touched.
  const same = skills().find(k => overlap(`${k.name} ${k.description}`, `${name} ${when}`) >= 0.6);
  if (same && same.by !== 'taurus') return undefined;
  const saved = saveSkill({ ...(same ? { id: same.id } : {}), name: same?.name ?? name, description: when, instructions, by: 'taurus', review: same ? same.review : true, on: same ? same.on : false, uses: (same?.uses ?? 0) + 1 });
  note('tool', same ? `Improved a skill Taurus wrote: ${saved.name}` : `Taurus wrote a new skill for you to keep or delete: ${saved.name}`, { by: 'taurus' });
  return { id: saved.id, name: saved.name, updated: Boolean(same) };
}

export const resetSkillLearning = () => { lastAt = 0; };
