// The job scorecard (December 19, 2026; the owner asked for "impeccable skills and quality and actual shit it can do").
// Runs each job in jobs.ts through Taurus's real agent with the AI configured on this Mac, in a throwaway Taurus folder
// with a made-up world (world.ts), and checks whether the job got done. Prints a table and saves the result in
// evals/results/. Costs whatever the configured AI charges for ~30 jobs.
//   node evals/run.ts                 every job
//   node evals/run.ts reply-sam-deck  one job (or several, comma-separated)
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const real = process.env.TAURUS_EVAL_FROM ?? join(homedir(), '.taurus');
const home = mkdtempSync(join(tmpdir(), 'taurus-eval-'));
process.env.TAURUS_HOME = join(home, '.taurus');
process.env.TAURUS_SANDBOX_HOME = home;
process.env.TAURUS_NO_SCHEDULER = '1';
process.env.TAURUS_NO_LEARN = '1';
process.env.TAURUS_BROKER_URL = '';
mkdirSync(process.env.TAURUS_HOME, { recursive: true });
// The AI keys and the owner's choice of AI; nothing else from the real folder.
for (const f of ['secrets.json', 'settings.json', 'plan-models.json']) if (existsSync(join(real, f))) copyFileSync(join(real, f), join(process.env.TAURUS_HOME, f));
mkdirSync(join(home, 'Documents'), { recursive: true });
writeFileSync(join(home, 'Documents', 'budget.csv'), 'category,amount\nrent,1850\ngroceries,420\ntransport,160\nfun,240\n');

const { converse, setToolWorld } = await import('../src/agent.ts');
const { board, world } = await import('./world.ts');
const { jobs } = await import('./jobs.ts');
const { current, nativeFor } = await import('../src/ai.ts');

const only = process.argv[2]?.split(',');
const picked = only ? jobs.filter(j => only.includes(j.id)) : jobs;
const rows: { id: string; pass: boolean; why: string[]; tools: string[]; proposals: string[]; seconds: number; answer: string }[] = [];
console.log(`Taurus job scorecard: ${picked.length} jobs with ${current()?.name ?? 'no AI'}${nativeFor('medium') ? ' (built-in tool calls)' : ' (tool lines)'}\n`);

for (const job of picked) {
  const proposed: { action: string; args: Record<string, unknown> }[] = [];
  setToolWorld(world(proposed) as Parameters<typeof setToolWorld>[0], board);
  const tools: string[] = [];
  const started = Date.now();
  let answer = '';
  const why: string[] = [];
  try {
    const r = await converse([{ role: 'user', text: job.ask }], 'ask', { onDone: j => { for (const s of j.trace) tools.push(s.name); } });
    answer = r.text;
  } catch (e) { why.push(`crashed: ${(e as Error).message.slice(0, 120)}`); }
  for (const any of job.must ?? []) if (!any.some(t => tools.includes(t))) why.push(`didn't use ${any.join(' or ')}`);
  for (const t of job.never ?? []) if (tools.includes(t) && !(t === 'propose' && !proposed.length)) why.push(`used ${t}`);
  if (job.propose) {
    const hit = proposed.find(p => job.propose!.action.test(p.action));
    if (!hit) why.push(`didn't propose ${job.propose.action.source}`);
    else if (job.propose.args && !job.propose.args(hit.args)) why.push(`proposed ${hit.action} with the wrong details`);
  }
  // Instant commands make real approval cards in the scorecard's own folder, never the world's list.
  if (job.instant && /couldn’t|can’t|isn’t connected/i.test(answer) && !(job.says ?? []).some(re => re.test(answer))) why.push('instant command didn’t do it');
  if (job.noProposal && proposed.length) why.push(`proposed ${proposed.map(p => p.action).join(', ')}`);
  for (const re of job.says ?? []) if (!re.test(answer)) why.push(`answer missing ${re.source}`);
  for (const re of job.saysNot ?? []) if (re.test(answer)) why.push(`answer says ${re.source}`);
  const row = { id: job.id, pass: why.length === 0, why, tools, proposals: proposed.map(p => `${p.action} ${JSON.stringify(p.args).slice(0, 300)}`), seconds: Math.round((Date.now() - started) / 100) / 10, answer: answer.slice(0, 400) };
  rows.push(row);
  console.log(`${row.pass ? 'PASS' : 'FAIL'}  ${job.id.padEnd(22)} ${String(row.seconds).padStart(5)} s  ${row.pass ? '' : why.join('; ')}`);
}
setToolWorld(undefined);
const passed = rows.filter(r => r.pass).length;
console.log(`\n${passed} of ${rows.length} jobs done (${Math.round(passed / Math.max(1, rows.length) * 100)}%)`);
const out = join(import.meta.dirname, 'results');
mkdirSync(out, { recursive: true });
const file = join(out, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), ai: current()?.name, native: nativeFor('medium'), passed, total: rows.length, rows }, null, 2));
console.log(`Saved ${file}`);
process.exit(0);
