import { useEffect, useSyncExternalStore } from 'react';
import { api, type Activity, type BrowserState } from './api';
import { chatTurns, oncePerFrame, subscribeChat } from './chat';
import type { ChatTurn } from './components/Ask';
import { subscribeSwarm, swarmSnapshot } from './components/Swarm';
import { faceFor, type Face } from './faces';

// Bots (owner, November 23, 2026: "small boxes ... around the taurus box ... depending on how many primary bots r working
// ... when u click on it ... a chat box ... of its thoughts ... a new tab on the left called Bots ... the entire chat with
// each bot"). Everyone who works for you: Taurus himself, his browser, and each helper of a swarm. App records what each
// one does into this store as it streams in (activity lines, your chat with Taurus, every step a helper takes), so a
// bot's history survives moving between pages. It lives in this window's memory only and is gone on reload; nothing is
// written anywhere. The Deck draws the boxes and the Agents window from it, the Bots page the full chat.

export type BotState = 'working' | 'waiting' | 'done' | 'failed' | 'idle';
export interface BotLine { at: string; kind: 'act' | 'thought' | 'result' | 'fail' | 'you' | 'reply'; text: string; ref?: string; running?: boolean }
export interface Bot {
  id: string; name: string; role: string; colour: string; state: BotState; doing: string; where?: string; frame?: string;
  // Working right now (drawn around Taurus), as opposed to remembered from earlier this session.
  live: boolean; lines: BotLine[];
  // Bots you made (November 24, 2026): their face, role, job and share of the helper cursors right now.
  face?: Face; roleId?: RoleId; job?: string; cursors?: number;
}
// A bot as the Deck draws it: everything but its lines, so it changes only when the bot itself does (its state, what it
// is doing), not with every word Taurus streams into his. The lines come from useBotLines, only where they show.
export type Member = Omit<Bot, 'lines'>;

const MAX_LINES = 300;
const lines = new Map<string, BotLine[]>();
// Where each ref sits in its bot's lines, counted from the bot's first line ever (`dropped` have fallen off the front),
// so finding the line to update is one lookup instead of a search through up to 300 lines on every word.
const refs = new Map<string, { at: Map<string, number>; dropped: number }>();
// The copy of each bot's lines that React last got, made again only for the bots whose lines changed since.
const copies = new Map<string, BotLine[]>();
const changed = new Set<string>();
const known = new Map<string, Omit<Bot, 'lines' | 'live'>>();
const listeners = new Set<() => void>();
let current: Bot[] = [];
let base: Bot[] = [];

function add(id: string, line: BotLine) {
  const list = lines.get(id) ?? [];
  const where = refs.get(id) ?? { at: new Map<string, number>(), dropped: 0 };
  // A line with the same ref is the same thing updating (a running step finishing, Taurus's answer streaming in).
  const seq = line.ref ? where.at.get(line.ref) : undefined;
  const same = seq === undefined ? -1 : seq - where.dropped;
  if (same >= 0) { const was = list[same]; if (was.text === line.text && was.kind === line.kind && was.running === line.running) return false; list[same] = { ...line, at: was.at }; }
  else { const last = list.at(-1); if (!line.ref && last && last.text === line.text && last.kind === line.kind) return false; if (line.ref) where.at.set(line.ref, where.dropped + list.length); list.push(line); }
  if (list.length > MAX_LINES) {
    const gone = list.splice(0, list.length - MAX_LINES);
    for (const l of gone) if (l.ref) where.at.delete(l.ref);
    where.dropped += gone.length;
  }
  lines.set(id, list); refs.set(id, where); changed.add(id);
  return true;
}
function copyOf(id: string) {
  let copy = copies.get(id);
  if (!copy || changed.has(id)) { copy = [...(lines.get(id) ?? [])]; copies.set(id, copy); changed.delete(id); }
  return copy;
}
const hostOf = (url?: string) => { try { return url ? new URL(url).host : ''; } catch { return url ?? ''; } };

// What the recorder reads (App's activity, browser and clock; the conversation and the swarm straight from their stores),
// and what it has already written down, so each run adds only what is new or changed instead of rereading everything.
const input: { log: Activity[]; browser: BrowserState | null; now: number } = { log: [], browser: null, now: Date.now() };
let seenLog: Activity[] = [];
let seenEntries = new Map<number, Activity>();
let seenTurns: ChatTurn[] = [];

function record() {
  const { log, browser, now } = input;
  const at = new Date().toISOString();
  if (log !== seenLog) {
    const entries = new Map<number, Activity>();
    for (const e of log) {
      entries.set(e.id, e);
      if (e.kind === 'feed' || seenEntries.get(e.id) === e) continue;
      add(e.kind === 'browser' ? 'browser' : 'taurus', { at: e.at, kind: e.state === 'failed' ? 'fail' : e.kind === 'ai' ? 'thought' : 'act', text: e.text, ref: `a${e.id}`, running: e.state === 'running' });
    }
    seenLog = log; seenEntries = entries;
  }
  const turns = chatTurns();
  if (turns !== seenTurns) {
    // Finished turns keep their objects; only the one streaming in (or a new one) is new.
    turns.forEach((t, i) => { if (t.text && t !== seenTurns[i]) add('taurus', { at, kind: t.role === 'user' ? 'you' : 'reply', text: t.text, ref: `t${i}` }); });
    seenTurns = turns;
  }
  if (browser?.open && browser.title) add('browser', { at, kind: 'act', text: `On ${browser.title}${browser.url ? ` (${hostOf(browser.url)})` : ''}` });

  // The newest running line (older than 90 s means it stalled) and the newest line of all, read from the end.
  let running: Activity | undefined, last: Activity | undefined;
  for (let i = log.length - 1; i >= 0 && !running; i--) {
    const e = log[i];
    if (e.kind === 'feed') continue;
    last ??= e;
    if (e.state === 'running' && now - Date.parse(e.at) < 90_000) running = e;
  }
  const live: Omit<Bot, 'lines' | 'live'>[] = [{ id: 'taurus', name: 'Taurus', role: 'Chief of staff', colour: 'var(--ink)', state: running ? 'working' : 'idle', doing: running?.text ?? (last ? `Last: ${last.text}` : 'Standing by.') }];
  if (browser?.open) live.push({ id: 'browser', name: 'Browser', role: 'Taurus’s browser', colour: '#7FC1EE', state: browser.loading || browser.by === 'taurus' ? 'working' : 'idle',
    doing: browser.title || 'Opening a page', where: hostOf(browser.url), frame: browser.frame });
  const { swarm, frames } = swarmSnapshot();
  const fresh = swarm && (swarm.state === 'running' || swarm.state === 'merging' || (swarm.endedAt && now - Date.parse(swarm.endedAt) < 5 * 60_000));
  if (swarm) for (const h of swarm.helpers) {
    const id = `h-${h.id}`;
    const state: BotState = h.state === 'opening' || h.state === 'working' ? 'working' : h.state === 'waiting' ? 'waiting' : h.state === 'done' ? 'done' : 'failed';
    const doing = h.state === 'done' && h.finding ? h.finding : h.state === 'failed' ? (h.error ?? `Couldn’t open ${h.host ?? h.label}`) : h.doing;
    add(id, { at: h.at || at, kind: h.state === 'done' && h.finding ? 'result' : h.state === 'failed' || h.state === 'stopped' ? 'fail' : h.act === 'look' || h.act === 'read' ? 'thought' : 'act', text: doing });
    const bot = { id, name: h.name, role: `Helper · ${swarm.job}`, colour: h.colour, state, doing, where: h.host, frame: frames[h.id] };
    if (fresh) live.push(bot); else known.set(id, { ...bot, frame: undefined, state: state === 'working' || state === 'waiting' ? 'idle' : state });
  }
  for (const b of live) known.set(b.id, b);
  const liveIds = new Set(live.map(b => b.id));
  base = [...live.map(b => ({ ...b, live: true, lines: copyOf(b.id) })),
    ...[...known.values()].filter(b => !liveIds.has(b.id)).map(b => ({ ...b, live: false, state: (b.state === 'working' ? 'idle' : b.state) as BotState, lines: copyOf(b.id) }))];
}

// The recorder runs, and the list is published, at most once a frame: a streamed answer or a busy swarm changes things
// far more often than the screen can show. A hidden tab runs no frames; it catches up from where it was when shown.
let recordDue = false;
const frame = oncePerFrame(() => { if (recordDue) { recordDue = false; record(); } publish(); });
const recordSoon = () => { recordDue = true; frame.soon(); };

// Called once, from App: keeps every bot's history and the current list up to date. The conversation and the swarm are
// read outside React, so the app doesn't re-render for them. `now` (App's half-minute clock) is what ages out a running
// line after 90 seconds and a finished swarm after five minutes, as before.
export function useBotRecorder(log: Activity[], browser: BrowserState | null, now: number) {
  useEffect(() => { input.log = log; input.browser = browser; input.now = now; recordSoon(); }, [log, browser, now]);
  useEffect(() => {
    const stopChat = subscribeChat(recordSoon), stopSwarm = subscribeSwarm(recordSoon);
    return () => { stopChat(); stopSwarm(); };
  }, []);
}

// ---------- Bots you make (owner, November 23, 2026: "in bots u cant create a new bot") ----------
// A bot you make has a profile and a job. It works on the job on its own, through Taurus (the same tools, approvals and
// rules), in its own conversation, so its steps and answers show in its own chat and you can keep talking to it there.
//
// November 24, 2026, the owner: "main subagents/bots the up to 15 one is only up to 15 acc bots ... agent swarm is the
// cursors each bot can have up to 10 cursors ... up to 150 in total one bot can use like 50 if the other ones r using
// none ... the workload gets distributed accordingly based on what agent has what roles ... each bot has its own profile
// like name, role, color ... face u can customize". The roster grows with the owner’s team and the shared cursor
// budget grows with active bots. Profiles are kept in this browser (localStorage); conversations last this session.

const BASE_CURSORS = 150, CURSORS_PER_ACTIVE_BOT = 10;
export const MAX_CURSORS = 50; // Current per-run limit in the server swarm.
export const ROLES = [
  { id: 'research', name: 'Research', weight: 3, about: 'Reads across many sites at once' },
  { id: 'shopping', name: 'Shopping', weight: 3, about: 'Compares prices and picks the best one' },
  { id: 'inbox', name: 'Inbox', weight: 2, about: 'Mail, Slack and messages' },
  { id: 'code', name: 'Code', weight: 2, about: 'Pull requests, issues and incidents' },
  { id: 'general', name: 'General', weight: 2, about: 'Anything you ask' },
  { id: 'schedule', name: 'Schedule', weight: 1, about: 'Calendar and meetings' },
  { id: 'writing', name: 'Writing', weight: 1, about: 'Drafts, replies and notes' },
  { id: 'health', name: 'Health', weight: 1, about: 'Sleep, recovery and workouts' },
  { id: 'money', name: 'Money', weight: 1, about: 'Revenue, spending and numbers' },
] as const;
export type RoleId = typeof ROLES[number]['id'];
export const roleOf = (id?: string) => ROLES.find(r => r.id === id) ?? ROLES[4];
export const BOT_COLOURS = ['#F57EB6', '#7FC1EE', '#FFB454', '#9BE38A', '#C79BFF', '#FF7A6B', '#5FE0D0', '#F2E46B', '#E8E6E1', '#8FA3FF'];

// The cursor pool, split among the bots at work by role weight, capped per bot; idle bots hold none.
export function shareCursors(list: { id: string; roleId?: string; state: BotState }[]): Map<string, number> {
  const out = new Map(list.map(b => [b.id, 0]));
  let open = list.filter(b => b.state === 'working');
  let pool = Math.max(BASE_CURSORS, open.length * CURSORS_PER_ACTIVE_BOT);
  const w = (b: { roleId?: string }) => roleOf(b.roleId).weight;
  for (;;) {
    const sum = open.reduce((t, b) => t + w(b), 0);
    const over = open.filter(b => (pool * w(b)) / sum >= MAX_CURSORS);
    if (!over.length) break;
    for (const b of over) { out.set(b.id, MAX_CURSORS); pool -= MAX_CURSORS; }
    open = open.filter(b => !over.includes(b));
    if (!open.length) return out;
  }
  if (!open.length) return out;
  const sum = open.reduce((t, b) => t + w(b), 0);
  const raw = open.map(b => ({ id: b.id, v: (pool * w(b)) / sum }));
  let left = pool;
  for (const r of raw) { const f = Math.floor(r.v); out.set(r.id, f); left -= f; }
  for (const r of [...raw].sort((a, b) => (b.v % 1) - (a.v % 1))) { if (left <= 0) break; out.set(r.id, out.get(r.id)! + 1); left--; }
  return out;
}

export interface Profile { id: string; name: string; roleId: RoleId; job: string; colour: string; face: Face }
interface Made extends Profile { state: BotState; doing: string; turns: { role: 'user' | 'assistant'; text: string }[] }
const made = new Map<string, Made>();
const KEY = 'taurus-bots';
function saveProfiles() {
  try { localStorage.setItem(KEY, JSON.stringify([...made.values()].map(({ id, name, roleId, job, colour, face }) => ({ id, name, roleId, job, colour, face })))); } catch { /* storage blocked: profiles last this visit */ }
}
(function loadProfiles() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Profile[];
    for (const p of Array.isArray(list) ? list : []) {
      if (!p?.id || typeof p.name !== 'string') continue;
      made.set(p.id, { id: p.id, name: p.name.slice(0, 40), roleId: roleOf(p.roleId).id, job: String(p.job ?? '').slice(0, 200), colour: /^#[\da-f]{6}$/i.test(p.colour) ? p.colour : BOT_COLOURS[0],
        face: p.face && Number.isFinite(p.face.horn) && Number.isFinite(p.face.eyes) ? p.face : faceFor(p.id), state: 'idle', doing: 'Ready.', turns: [] });
    }
  } catch { /* nothing saved, or storage blocked */ }
})();
let shares = new Map<string, number>();
// What was last published, by id, and the Deck's view of it (no lines).
let published = new Map<string, Bot>();
let roster: Member[] = [];
let rosterById = new Map<string, Member>();
const memberFor = new WeakMap<Bot, Member>();
const sameFields = <T extends object>(a: T, b: T) => { const keys = Object.keys(a) as (keyof T)[]; return keys.length === Object.keys(b).length && keys.every(k => a[k] === b[k]); };
function memberOf(b: Bot): Member {
  let m = memberFor.get(b);
  if (!m) {
    const fresh: Partial<Bot> = { ...b };
    delete fresh.lines;
    const was = rosterById.get(b.id);
    m = was && sameFields(was, fresh as Member) ? was : fresh as Member;
    memberFor.set(b, m);
  }
  return m;
}
// A bot that didn't change keeps the same object, and nothing is published when no bot changed, so nothing re-renders
// for nothing.
function publish() {
  shares = shareCursors([...made.values()]);
  const mine = [...made.values()].map(m => ({ id: m.id, name: m.name, role: roleOf(m.roleId).name, colour: m.colour, state: m.state, doing: m.doing, live: m.state === 'working',
    lines: copyOf(m.id), face: m.face, roleId: m.roleId, job: m.job, cursors: shares.get(m.id) ?? 0 }));
  const next = [...base.slice(0, 1), ...mine, ...base.slice(1)].map(b => { const was = published.get(b.id); return was && sameFields(was, b) ? was : b; });
  if (next.length === current.length && next.every((b, i) => b === current[i])) return;
  current = next;
  published = new Map(next.map(b => [b.id, b]));
  const members = next.map(memberOf);
  if (members.length !== roster.length || members.some((m, i) => m !== roster[i])) { roster = members; rosterById = new Map(members.map(m => [m.id, m])); }
  listeners.forEach(l => l());
}
export const isMadeBot = (id: string) => made.has(id);
export const madeCount = () => made.size;
export const profileOf = (id: string): Profile | undefined => { const m = made.get(id); return m && { id: m.id, name: m.name, roleId: m.roleId, job: m.job, colour: m.colour, face: m.face }; };
const newId = () => `mine-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
// start: false makes the bot without giving it work yet.
export function makeBot(p: Omit<Profile, 'id'>, start = true): string {
  const id = newId();
  made.set(id, { id, name: p.name.trim().slice(0, 40) || `Bot ${made.size + 1}`, roleId: roleOf(p.roleId).id, job: p.job.trim().slice(0, 200), colour: p.colour, face: p.face, state: 'idle', doing: 'Ready.', turns: [] });
  saveProfiles(); publish();
  if (start && p.job.trim()) tellBot(id, p.job).catch(() => undefined);
  return id;
}
export function updateBot(id: string, p: Partial<Omit<Profile, 'id'>>) {
  const m = made.get(id);
  if (!m) return;
  if (p.name !== undefined) m.name = p.name.trim().slice(0, 40) || m.name;
  if (p.roleId !== undefined) m.roleId = roleOf(p.roleId).id;
  if (p.job !== undefined) m.job = p.job.trim().slice(0, 200);
  if (p.colour !== undefined && /^#[\da-f]{6}$/i.test(p.colour)) m.colour = p.colour;
  if (p.face) m.face = p.face;
  saveProfiles(); publish();
}
export function removeBot(id: string) { if (made.delete(id)) { lines.delete(id); refs.delete(id); copies.delete(id); changed.delete(id); saveProfiles(); publish(); } }
// The names you can call your bots by ("hey Jade", November 24, 2026), for the wake word in Voice.tsx.
export const botNames = () => [...made.values()].map(m => ({ id: m.id, name: m.name }));
// Resolves to what the bot answered, or null when it was busy or the message was empty.
// spoken: called by voice ("hey Jade"), so the Mac's pill under the notch follows it. Either way its cursor and helpers
// wear its name and colour.
export async function tellBot(id: string, text: string, spoken = false): Promise<string | null> {
  const m = made.get(id);
  if (!m || !text.trim() || m.state === 'working') return null;
  const at = () => new Date().toISOString();
  const n = m.turns.length;
  m.turns.push({ role: 'user', text: text.trim() });
  add(id, { at: at(), kind: 'you', text: text.trim(), ref: `u${n}` });
  m.state = 'working'; m.doing = 'Working on it'; publish();
  const cursors = Math.max(1, shares.get(id) ?? 10);
  let reply = '', steps = 0;
  const role = roleOf(m.roleId);
  const intro = `You are "${m.name}", one of the owner's bots in Taurus. Your role: ${role.name} (${role.about.toLowerCase()}).${m.job ? ` Your standing job: ${m.job}.` : ''} You have ${cursors} helper cursors right now; if you send helpers out, send at most ${cursors}. Work on it now and answer briefly.

`;
  // The streamed reply is written down at most once a frame. A step, a reset or an error first writes down the words
  // before it, so nothing lands out of order.
  const paint = oncePerFrame(() => { add(id, { at: at(), kind: 'reply', text: reply, ref: `r${n}` }); publish(); });
  try {
    const answer = await api.askStream(m.turns.map((t, i) => i === m.turns.length - 1 && t.role === 'user' ? { ...t, text: intro + t.text } : t), { via: spoken ? 'talk' : 'ask', cursors, bot: { name: m.name, colour: m.colour, horn: m.face.horn, eyes: m.face.eyes, heard: text.trim() } }, {
      step: s => { paint.flush(); add(id, { at: at(), kind: 'act', text: s, ref: `s${n}-${steps++}` }); m.doing = s; frame.soon(); },
      text: d => { reply += d; paint.soon(); },
      reset: () => { paint.flush(); reply = ''; },
    });
    paint.cancel();
    const said = answer.text || reply || 'Done.';
    m.turns.push({ role: 'assistant', text: said });
    add(id, { at: at(), kind: 'reply', text: said, ref: `r${n}` });
    m.state = 'done'; m.doing = said.split('\n')[0].slice(0, 120);
    publish();
    return said;
  } catch (e) {
    paint.flush();
    add(id, { at: at(), kind: 'fail', text: (e as Error).message || 'That didn’t work.', ref: `f${n}` });
    m.state = 'failed'; m.doing = 'Stopped';
    publish();
    throw e;
  }
}
// The bots you made are there as soon as the window opens, before anything else reports in.
publish();

const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
// Everyone, Taurus first: the bots working now, then the ones remembered from earlier this session.
export function useBots(): Bot[] {
  return useSyncExternalStore(subscribe, () => current);
}
// The same, without the lines (the Deck): it stays the same array while only lines change.
export function useBotRoster(): Member[] {
  return useSyncExternalStore(subscribe, () => roster);
}
// One bot's lines (the Deck's Agents window), or none while id is null.
const noLines: BotLine[] = [];
export function useBotLines(id: string | null): BotLine[] {
  return useSyncExternalStore(subscribe, () => (id && published.get(id)?.lines) || noLines);
}

export const stateNames: Record<BotState, string> = { working: 'Working', waiting: 'Waiting', done: 'Done', failed: 'Stopped', idle: 'Idle' };
// Made once: building a formatter on every call cost about 40 µs, on every render. Same output as toLocaleTimeString.
const TIME = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
export const timeOf = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? 'Invalid Date' : TIME.format(d); };
