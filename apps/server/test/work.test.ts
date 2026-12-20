// What Taurus is doing now, and Stop from any surface (December 20, 2026): one state on the ring stream that the bar,
// cursor, notch, dashboard and iPhone all read. Fake AI, fake pages, fake tool results; nothing opens or is sent.
// Run: pnpm --dir apps/server test
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { runInNewContext } from 'node:vm';

process.env.TAURUS_HOME = mkdtempSync(join(tmpdir(), 'taurus-work-'));
process.env.TAURUS_BROKER_URL = '';
for (const key of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'OPENROUTER_API_KEY']) delete process.env[key];
const { store } = await import('../src/store.ts');
const work = await import('../src/work.ts');
const ring = await import('../src/ring.ts');
const swarm = await import('../src/swarm.ts');
const hands = await import('../src/hands.ts');
const { converse, setToolWorld } = await import('../src/agent.ts');
const { barScript } = await import('../src/browser.ts');
import type { HelperPage, Mark } from '../src/browser.ts';
import type { WorkState } from '../src/work.ts';

/* eslint-disable @typescript-eslint/no-explicit-any -- fake payloads */
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

// A screen on /api/ring/stream: the same line the notch, the desktop app, the dashboard and the iPhone listen on.
function screen() {
  const seen: WorkState[] = [];
  const res: any = {
    writeHead() { return res; },
    write(chunk: string) {
      for (const block of chunk.split('\n\n')) {
        const ev = block.match(/^event: (\w+)$/m), data = block.match(/^data: (.*)$/m);
        if (ev?.[1] === 'work' && data) seen.push(JSON.parse(data[1]));
      }
      return true;
    },
    on(name: string, fn: () => void) { if (name === 'close') res.closeFn = fn; return res; },
  };
  ring.listen(res);
  return { seen, latest: () => seen.at(-1), close: () => res.closeFn?.() };
}
const hangingPage = (marks?: Mark[]) => async (): Promise<HelperPage> => ({
  ...(marks ? { mark(m: Mark) { marks.push(m); } } : {}),
  async goto() { await new Promise(() => undefined); return { url: '', title: '' }; },
  async read() { return { url: '', title: '', text: '', links: [] }; },
  async spots() { return []; },
  async scroll() { /* nothing */ },
  async frame() { return undefined; },
  async close() { /* nothing */ },
});

afterEach(() => { work.resetWork(); swarm.resetSwarm(); swarm.useTestPages(); setToolWorld(undefined); });

test('one state for every surface: a job starts, updates and ends on the ring stream, and a new screen catches up', async () => {
  const a = screen();
  const w = work.startWork({ job: 'Find a quiet table for two near Union Square on Friday at eight', kind: 'browser', where: 'opentable.com', helper: { name: 'Taurus', colour: '#ECEBE6' } });
  assert.equal(a.latest()?.now?.job, 'Find a quiet table for two near Union Square on Friday at eight');
  assert.equal(a.latest()?.now?.kind, 'browser');
  assert.equal(a.latest()?.now?.helper?.name, 'Taurus');
  // A screen opened mid-job is told straight away.
  const b = screen();
  assert.equal(b.seen.length, 1);
  assert.equal(b.latest()?.now?.id, w.id);
  // Helper moves are coalesced: many updates, one message a quarter second later.
  const before = a.seen.length;
  for (let i = 0; i < 20; i++) w.set({ where: `site${i % 3}.example.com`, helper: { name: `Scout ${i % 2 + 1}`, colour: '#5BC0FF' } });
  assert.equal(a.seen.length, before);
  await sleep(300);
  assert.equal(a.seen.length, before + 1);
  assert.equal(a.latest()?.now?.where, 'site1.example.com');
  // A colour that isn't a colour is never passed on to a surface.
  w.set({ helper: { name: 'Odd', colour: 'red;background:url(x)' } });
  await sleep(300);
  assert.equal(work.workState().now?.helper?.colour, '#5BC0FF');
  w.end();
  assert.equal(a.latest()?.now, null);
  assert.equal(a.latest()?.last?.ended, 'done');
  assert.ok(a.latest()!.seq > b.seen[0].seq);
  a.close(); b.close();
});

test('Stop from any surface aborts the work and clears every screen in the same message', () => {
  const a = screen(), b = screen();
  const first = work.startWork({ job: 'Read three pages', kind: 'browser' });
  const second = work.startWork({ job: 'Tidy a Canva draft', kind: 'app', where: 'Canva' });
  assert.equal(a.latest()?.now?.job, 'Tidy a Canva draft', 'the newest job is the one shown');
  let aborted = 0;
  first.signal.addEventListener('abort', () => aborted++);
  second.signal.addEventListener('abort', () => aborted++);
  const started = Date.now();
  const after = work.stopWork('phone');
  assert.ok(Date.now() - started < 2000);
  assert.equal(aborted, 2, 'every job on this computer stops');
  assert.equal(after.now, null);
  for (const s of [a, b]) { assert.equal(s.latest()?.now, null); assert.equal(s.latest()?.last?.ended, 'stopped'); assert.equal(s.latest()?.last?.by, 'phone'); }
  // The work winding down afterwards changes nothing on the screens.
  const count = a.seen.length;
  first.end(); second.end('failed');
  assert.equal(a.seen.length, count);
  assert.equal(work.workState().last?.ended, 'stopped');
  // Stop with nothing running is harmless.
  assert.equal(work.stopWork('notch').now, null);
  assert.ok(work.isStopFrom('bar') && work.isStopFrom('notch') && !work.isStopFrom('toString') && !work.isStopFrom(5));
  a.close(); b.close();
});

test('the job reads as a few words, and "stop" in any phrasing is a stop', () => {
  assert.equal(work.few('hey Taurus, can you book me a table at Nopa for Friday'), 'Book me a table at Nopa for Friday');
  assert.equal(work.few('compare the price of the Sony WH-1000XM6 across every big store and tell me the cheapest one'), 'Compare the price of the Sony WH-1000XM6 across every big…');
  for (const s of ['Stop', 'stop!', 'Taurus stop', 'hey taurus, stop it', 'cancel that', 'stop what you’re doing', 'Stop everything']) assert.ok(work.stopWorkPhrase(s), s);
  for (const s of ['stop the music', 'stop by the store tomorrow', 'when does the bus stop']) assert.ok(!work.stopWorkPhrase(s), s);
});

test('a swarm is a job: its active helper shows, and Stop on the notch calls every helper home', async () => {
  const marks: Mark[] = [];
  swarm.useTestPages(hangingPage(marks));
  const s = screen();
  const running = swarm.runSwarm(swarm.tasks('Check four pages', [1, 2, 3, 4].map(i => ({ label: `p${i}`, url: `https://p${i}.example.com/` }))), { merge: 'rules' });
  await sleep(40);
  assert.equal(s.latest()?.now?.kind, 'swarm');
  assert.equal(s.latest()?.now?.helpers, 4);
  assert.equal(s.latest()?.now?.job, 'Check four pages');
  assert.ok(marks.some(m => m.name === 'Scout 1'), 'each helper page is told whose it is, for its bar and cursor');
  work.stopWork('notch');
  assert.equal(s.latest()?.now, null);
  const done = await running;
  assert.equal(done.state, 'stopped');
  assert.ok(done.helpers.every(h => h.state === 'stopped'));
  assert.equal(s.latest()?.last?.by, 'notch');
  s.close();
});

test('stopping the swarm from its panel, or taking the mouse back, is the same Stop', async () => {
  swarm.useTestPages(hangingPage());
  const s = screen();
  let running = swarm.runSwarm(swarm.tasks('Three pages', [1, 2, 3].map(i => ({ label: `p${i}`, url: `https://q${i}.example.com/` }))), { merge: 'rules' });
  await sleep(30);
  swarm.stopSwarm();
  assert.equal(s.latest()?.now, null);
  assert.equal(s.latest()?.last?.by, 'app');
  await running;
  running = swarm.runSwarm(swarm.tasks('Three more', [1, 2, 3].map(i => ({ label: `p${i}`, url: `https://r${i}.example.com/` }))), { merge: 'rules' });
  await sleep(30);
  hands.stopped('you moved the mouse');
  assert.equal(s.latest()?.now, null);
  assert.equal(s.latest()?.last?.by, 'mouse');
  assert.equal((await running).state, 'stopped');
  s.close();
});

test('browsing makes the turn a job; Stop from the phone ends it before the next step and the AI is not asked again', async () => {
  let asks = 0;
  const replies = [
    () => '<tool>{"name": "browse", "args": {"url": "https://tables.example.com/nopa"}}</tool>',
    () => { work.stopWork('phone'); return '<tool>{"name": "browse_click", "args": {"text": "7:30 pm"}}</tool>'; },
    () => 'Booked.',
  ];
  const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
  globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    if (/openrouter\.ai\/api\/v1\/chat\/completions$/.test(String(input))) {
      const body = JSON.parse(String(init.body));
      if (String(body.messages[0]?.content).startsWith('You write the single line')) return json({ choices: [{ message: { content: 'Brief.' } }] });
      asks++;
      return json({ choices: [{ message: { role: 'assistant', content: replies.shift()!() } }] });
    }
    throw new Error(`Unexpected request: ${String(input)}`);
  }) as typeof fetch;
  store.setSecrets({ OPENROUTER_API_KEY: 'or-test', OPENROUTER_MODEL: 'example/model:free' });
  const ran: string[] = [];
  setToolWorld(call => { ran.push(call.name); return { url: 'https://tables.example.com/nopa', title: 'Nopa', text: 'Tables at 7:30 pm' }; });
  const s = screen();
  const reply = await converse([{ role: 'user', text: 'Hey Taurus, find me a table at Nopa on Friday' }], 'ask');
  assert.equal(reply.text, 'Stopped. Anything already done stays done.');
  assert.deepEqual(ran, ['browse'], 'the click after Stop never ran');
  assert.equal(asks, 2);
  const started = s.seen.find(x => x.now)!;
  assert.equal(started.now!.job, 'Find me a table at Nopa on Friday');
  assert.equal(started.now!.kind, 'browser');
  assert.equal(started.now!.where, 'tables.example.com');
  assert.equal(s.latest()?.now, null);
  assert.equal(s.latest()?.last?.by, 'phone');
  // Saying "stop" with nothing running doesn't pretend to stop anything.
  assert.equal(work.working(), false);
  s.close();
});

test('the bar inside Taurus’s Chrome windows: shown while working, no job text, Stop only on a real click, gone on stop', () => {
  // A small stand-in document, enough for the bar's own DOM calls.
  class Node {
    tag: string; children: any[] = []; parent: any = null; textContent = ''; hidden = false; className = ''; type = ''; shadow: any;
    style: any = { setProperty(k: string, v: string) { this[k] = v; } };
    attrs: Record<string, string> = {}; listeners: Record<string, ((e: any) => void)[]> = {};
    constructor(tag: string) { this.tag = tag; }
    append(...kids: any[]) { for (const k of kids) { const n = typeof k === 'string' ? Object.assign(new Node('#text'), { textContent: k }) : k; n.parent = this; this.children.push(n); } }
    appendChild(k: any) { this.append(k); return k; }
    replaceChildren(...kids: any[]) { this.children = []; this.append(...kids); }
    setAttribute(k: string, v: string) { this.attrs[k] = v; }
    addEventListener(t: string, fn: (e: any) => void) { (this.listeners[t] ??= []).push(fn); }
    remove() { if (this.parent) { this.parent.children = this.parent.children.filter((c: any) => c !== this); this.parent = null; } }
    get isConnected() { let n: any = this; while (n.parent) n = n.parent; return n.tag === 'html'; }
    attachShadow() { this.shadow = new Node('#shadow'); return this.shadow; }
    get text(): string { return [this.textContent, ...this.children.map((c: any) => c.text)].join(''); }
    querySelector(sel: string): any { const cls = sel.slice(1); for (const c of this.children) { if (c.className === cls || c.tag === sel) return c; const f = c.querySelector(sel); if (f) return f; } return null; }
  }
  const html = new Node('html');
  let stops = 0;
  const win: any = { __taurusStop: () => { stops++; } };
  win.top = win;
  const ctx = { window: win, document: { documentElement: html, createElement: (t: string) => new Node(t), createElementNS: (_: string, t: string) => new Node(t) }, CSSStyleSheet: class { replaceSync() { /* styles */ } } };
  runInNewContext(barScript, ctx);
  assert.equal(typeof win.__taurusBar, 'function');
  win.__taurusBar({ on: true, name: 'Scout 3', colour: '#5BC0FF', point: { x: 120, y: 300 } });
  const host = html.children[0];
  assert.equal(host.tag, 'taurus-working', 'on <html>, outside <body>, so page reads never include it');
  const shadow = host.shadow;
  assert.match(shadow.text, /Taurus is working here/);
  assert.match(shadow.text, /Scout 3/);
  assert.match(shadow.text, /Stop/);
  assert.equal(shadow.querySelector('.cur').hidden, false);
  const button = shadow.querySelector('button');
  button.listeners.click[0]({ isTrusted: false });
  assert.equal(stops, 0, 'a page faking a click does nothing');
  button.listeners.click[0]({ isTrusted: true });
  assert.equal(stops, 1);
  win.__taurusBar({ on: false });
  assert.equal(html.children.length, 0, 'gone the moment work stops');
});
