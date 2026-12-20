import { randomUUID } from 'node:crypto';
import { note } from './activity.ts';
import { onConnect, send } from './ring.ts';

// What Taurus is doing on your computer right now (December 20, 2026: "make it obvious, everywhere at once, when Taurus
// is working on the owner's computer ... Stop on any surface stops the work everywhere"). One answer for every surface:
// the bar on the window Taurus drives, its cursor, the notch, the dashboard and the iPhone's Live Activity all read the
// `work` event on /api/ring/stream (the same line rings travel), and Stop on any of them comes here. A stop clears
// every surface at once; the work itself sees its signal abort and winds down behind it. Kept in memory only.

export type WorkKind = 'browser' | 'app' | 'swarm';
export interface WorkHelper { name: string; colour: string }
export interface WorkNow {
  id: string;
  // The job in a few words, as the owner asked it.
  job: string;
  kind: WorkKind;
  // The site or app it is in.
  where?: string;
  // The helper with the pointer (or the newest one moving), in its own colour.
  helper?: WorkHelper;
  // How many helpers are out, for a swarm.
  helpers?: number;
  state: 'working';
  since: string;
}
export type StopFrom = 'bar' | 'notch' | 'app' | 'phone' | 'voice' | 'mouse' | 'menu';
export interface WorkEnd { id: string; job: string; ended: 'done' | 'stopped' | 'failed'; by?: StopFrom; at: string }
export interface WorkState { now: WorkNow | null; last: WorkEnd | null; seq: number }

export interface Work {
  id: string;
  // Aborts the moment the owner presses Stop anywhere.
  signal: AbortSignal;
  readonly stopped: boolean;
  set(patch: Partial<Pick<WorkNow, 'job' | 'where' | 'helper' | 'helpers' | 'kind'>>): void;
  end(how?: 'done' | 'failed'): void;
}

interface Entry { now: WorkNow; controller: AbortController }
const active = new Map<string, Entry>();
const watchers = new Set<(state: WorkState) => void>();
let last: WorkEnd | null = null;
let seq = 0;
let later: NodeJS.Timeout | undefined;

const tidy = (text: string, max: number) => text.replace(/\s+/g, ' ').trim().slice(0, max);
const helperOk = (h?: WorkHelper) => (h && /^#[0-9a-f]{6}$/i.test(h.colour) ? { name: tidy(h.name, 40) || 'Taurus', colour: h.colour } : undefined);
const newest = () => [...active.values()].at(-1);

export function workState(): WorkState {
  const top = newest();
  return { now: top ? { ...top.now, ...(top.now.helper ? { helper: { ...top.now.helper } } : {}) } : null, last: last && { ...last }, seq };
}
export const working = () => active.size > 0;

function publish() {
  clearTimeout(later); later = undefined;
  seq++;
  const state = workState();
  send('work', state);
  for (const fn of watchers) { try { fn(state); } catch { /* one surface failing never stops the others */ } }
}
// Helpers move many times a second: their updates go out at most four times a second. Starts, ends and stops go now.
const soon = () => { later ??= setTimeout(publish, 250); };

// In-process surfaces (the bar inside Taurus's Chrome windows) follow along here.
export function onWork(fn: (state: WorkState) => void) { watchers.add(fn); return () => { watchers.delete(fn); }; }

export function startWork(input: { job: string; kind: WorkKind; where?: string; helper?: WorkHelper; helpers?: number }): Work {
  const id = randomUUID();
  const controller = new AbortController();
  const now: WorkNow = { id, job: tidy(input.job, 80) || 'A job on your computer', kind: input.kind, state: 'working', since: new Date().toISOString() };
  if (input.where) now.where = tidy(input.where, 60);
  const helper = helperOk(input.helper);
  if (helper) now.helper = helper;
  if (input.helpers) now.helpers = Math.max(1, Math.round(input.helpers));
  active.set(id, { now, controller });
  publish();
  return {
    id, signal: controller.signal,
    get stopped() { return controller.signal.aborted; },
    set(patch) {
      if (!active.has(id)) return;
      let changed = false;
      const job = patch.job === undefined ? '' : tidy(patch.job, 80);
      if (job && job !== now.job) { now.job = job; changed = true; }
      if (patch.kind && patch.kind !== now.kind) { now.kind = patch.kind; changed = true; }
      if (patch.where !== undefined && (tidy(patch.where, 60) || undefined) !== now.where) { now.where = tidy(patch.where, 60) || undefined; changed = true; }
      if (patch.helpers !== undefined && patch.helpers !== now.helpers) { now.helpers = patch.helpers; changed = true; }
      const h = helperOk(patch.helper);
      if (h && (h.name !== now.helper?.name || h.colour !== now.helper?.colour)) { now.helper = h; changed = true; }
      if (changed) soon();
    },
    end(how = 'done') {
      if (!active.delete(id)) return;
      last = { id, job: now.job, ended: how, at: new Date().toISOString() };
      publish();
    },
  };
}

const fromWords: Record<StopFrom, string> = { bar: 'the bar on the window', notch: 'the notch', app: 'the dashboard', phone: 'your iPhone', voice: 'your voice', mouse: 'taking the mouse back', menu: 'the menu bar' };
export const isStopFrom = (v: unknown): v is StopFrom => typeof v === 'string' && Object.hasOwn(fromWords, v);

// Stop, from any surface: every job on this computer stops, and every surface clears in the same instant.
export function stopWork(from: StopFrom): WorkState {
  if (!active.size) return workState();
  const stopping = [...active.values()];
  active.clear();
  const top = stopping.at(-1)!.now;
  last = { id: top.id, job: top.job, ended: 'stopped', by: from, at: new Date().toISOString() };
  publish();
  for (const e of stopping) e.controller.abort(new Error('Stopped by the owner'));
  note('mac', `Stopped from ${fromWords[from]}: ${top.job}`, { by: 'you' });
  return workState();
}

// The job in a few words: the owner's own, cut at a word near 60 characters.
export function few(text: string, max = 60) {
  const t = tidy(text, 400).replace(/^(?:hey |hi |yo |ok |okay )?taurus[,.!]?\s*/i, '').replace(/^(?:can you|could you|please|pls)\s+/i, '');
  if (t.length <= max) return t.charAt(0).toUpperCase() + t.slice(1);
  const cut = t.slice(0, max + 1).replace(/\s+\S*$/, '').replace(/[,;:.\s]+$/, '');
  return `${cut.charAt(0).toUpperCase()}${cut.slice(1)}…`;
}

// "Stop", "stop Taurus", "cancel that", "stop what you're doing".
export function stopWorkPhrase(raw: string) {
  const t = raw.toLowerCase().replace(/[’']/g, '').replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:hey |yo |hi |ok )?taurus /, '');
  return /^(?:stop|cancel|abort|halt|quit)(?: it| that| this| now| taurus| everything| all| working| the job| what youre doing| please)*$/.test(t);
}

// A screen that opens mid-job catches up straight away.
onConnect(() => [{ event: 'work', data: workState() }]);

// For tests.
export function resetWork() { for (const e of active.values()) e.controller.abort(); active.clear(); last = null; clearTimeout(later); later = undefined; }
