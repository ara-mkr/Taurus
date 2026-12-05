import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, test } from 'node:test';

const home = process.env.TAURUS_HOME = mkdtempSync(join(tmpdir(), 'taurus-job-watch-'));
const { feed, removeScan, runDueScans, runScan, saveScan, scans } = await import('../src/scans.ts');
const { pending } = await import('../src/actions/index.ts');
const { store } = await import('../src/store.ts');
const greenhouse = 'https://boards-api.greenhouse.io/v1/boards/example/jobs';
const lever = 'https://api.lever.co/v0/postings/example?mode=json';
const leverEu = 'https://api.eu.lever.co/v0/postings/example?mode=json';
const ashby = 'https://api.ashbyhq.com/posting-api/job-board/example';
const job = (id: number, title = 'Embedded Systems Intern') => ({ id, title, location: { name: 'Boston, MA' } });
const create = (boards = ['greenhouse:example']) => saveScan({ name: 'Engineering internships', jobWatch: { boards, roles: ['Internship'] } });

const original = globalThis.fetch;
const responses = new Map<string, () => Response | Promise<Response>>();
const requests: string[] = [];
globalThis.fetch = async (input, init) => {
  const url = String(input);
  requests.push(url);
  assert.equal(init?.method ?? 'GET', 'GET');
  assert.equal(init?.redirect, 'error');
  assert.equal(new Headers(init?.headers).has('Authorization'), false);
  const respond = responses.get(url);
  assert.ok(respond, `Unexpected request to ${url}`);
  return respond();
};
afterEach(() => {
  for (const scan of scans()) if (scan.jobWatch) removeScan(scan.id);
  requests.length = 0;
  responses.clear();
});
after(() => { globalThis.fetch = original; rmSync(home, { recursive: true, force: true }); });

test('a configured watch runs daily, keeps real links, and only posts each match once', async () => {
  const scan = create(['https://job-boards.greenhouse.io/example', 'lever:example', 'https://jobs.ashbyhq.com/example', 'https://jobs.eu.lever.co/example']);
  let jobs = [job(12), job(13, 'Internal Audit Director')];
  responses.set(greenhouse, () => Response.json({ jobs }));
  responses.set(lever, () => Response.json([
    { text: 'Hardware Design', hostedUrl: 'https://jobs.lever.co/example/abc?tracking=1', categories: { commitment: 'Internship' } },
    { text: 'Electrical Intern', hostedUrl: 'https://example.com/not-a-job' },
  ]));
  responses.set(ashby, () => Response.json({ jobs: [
    { title: 'Firmware Intern', jobUrl: 'https://jobs.ashbyhq.com/example/ghi', isListed: true },
    { title: 'Mechatronics Intern', jobUrl: 'https://jobs.ashbyhq.com/example/jkl', isListed: false },
  ] }));
  responses.set(leverEu, () => Response.json([{ text: 'Robotics Intern', hostedUrl: 'https://jobs.eu.lever.co/example/mno' }]));
  await runDueScans();
  assert.equal(scan.everyMinutes, 1440);
  assert.deepEqual(requests.sort(), [greenhouse, lever, ashby, leverEu].sort());
  assert.deepEqual(feed().filter(f => f.scan === scan.id).map(f => [f.kind, f.text, f.url]), [
    ['job', 'Robotics Intern', 'https://jobs.eu.lever.co/example/mno'],
    ['job', 'Firmware Intern', 'https://jobs.ashbyhq.com/example/ghi'],
    ['job', 'Hardware Design', 'https://jobs.lever.co/example/abc'],
    ['job', 'Embedded Systems Intern · Boston, MA', 'https://job-boards.greenhouse.io/example/jobs/12'],
  ]);
  await runDueScans();
  assert.equal(requests.length, 4);
  jobs = [...jobs, job(14, 'Mechanical Engineering Internship')];
  await runDueScans(Date.now() + 86_400_000);
  const noticed = feed().filter(f => f.scan === scan.id);
  assert.equal(noticed.length, 5);
  assert.match(noticed[0].text, /Mechanical Engineering/);
  assert.equal(pending().length, 0);
});

test('a failed board leaves working boards usable and remaining matches eligible on the next run', async () => {
  const scan = create(['greenhouse:example', 'lever:example']);
  responses.set(greenhouse, () => Response.json({ jobs: Array.from({ length: 12 }, (_, i) => job(20 + i)) }));
  responses.set(lever, () => Response.json({ error: 'private response details' }, { status: 503 }));
  const first = await runScan(scan.id);
  assert.equal(first.updates, 10);
  assert.deepEqual(first.errors, ['Couldn’t read lever:example (HTTP 503).']);
  assert.match(first.note, /next check/);
  // Simulate a stop after writing the feed but before saving the deduplication cursor.
  store.saveDoc('scan-seen.json', {});
  const second = await runScan(scan.id);
  assert.equal(second.updates, 2);
  assert.equal(feed().filter(f => f.scan === scan.id).length, 12);
  assert.equal((await runScan(scan.id)).updates, 0);
});

test('pause during a scheduled check suppresses results and an overlapping scheduler skips the running check', async () => {
  const scan = create();
  let release!: (value: Response) => void;
  responses.set(greenhouse, () => new Promise(resolve => { release = resolve; }));
  const running = runDueScans();
  await runDueScans();
  assert.equal(requests.length, 1);
  saveScan({ id: scan.id, on: false });
  release(Response.json({ jobs: [job(99)] }));
  await running;
  await runDueScans();
  assert.equal(requests.length, 1);
  assert.equal(feed().some(f => f.scan === scan.id), false);
});

test('job watches accept only supported boards and valid phrases without converting existing scans', () => {
  assert.throws(() => create(['https://job-boards.greenhouse.io.example.com/example']), /Use a Greenhouse/);
  assert.throws(() => create(['ashby:../../example']), /Use a Greenhouse/);
  assert.throws(() => saveScan({ jobWatch: { boards: ['lever:example'], roles: ['   '] } }), /role phrase/);
  assert.throws(() => saveScan({ id: 's-default', jobWatch: { boards: ['lever:example'], roles: ['Intern'] } }), /separate job watch/);
});
