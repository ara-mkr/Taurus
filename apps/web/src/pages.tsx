import { lazy, Suspense, type ComponentType } from 'react';

// The pages Home doesn't need (perf.md fix 9), each in its own chunk: launch downloads, parses and runs less script.
// Every export has the same name and props as the component it stands for, so App.tsx only changes where it imports
// from. A moment after launch the chunks are fetched while the browser is idle, so the first visit to each page is
// still instant; a cold deep link (#brain, #connections/<id>, ...) fetches its own chunk first.

type Chunk<M> = { get: () => Promise<M>; now: () => M | undefined };

// One chunk, asked for at most once at a time. A failed fetch is forgotten so the next visit tries again.
function chunk<M>(load: () => Promise<M>): Chunk<M> {
  let ready: M | undefined;
  let pending: Promise<M> | undefined;
  return {
    get: () => pending ??= load().then(m => (ready = m), (e: unknown) => { pending = undefined; throw e; }),
    now: () => ready,
  };
}

// React renders a lazy component without suspending when its thenable answers at once, so a warmed page shows in the
// same frame as the switch, with no empty frame first.
const settled = <T,>(value: T) => ({ then: (done: (v: T) => void) => done(value) }) as unknown as Promise<T>;

// A chunk that can't be fetched usually means a newer build replaced it while this page was open: reload once to get
// the current build. If that already happened a moment ago, the page stays empty instead of taking the app down.
const RELOADED = 'taurus-chunk-reload';
const Empty = () => null;
function missing<P>(): Promise<{ default: ComponentType<P> }> {
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED) ?? 0) > 30_000) {
      sessionStorage.setItem(RELOADED, String(Date.now()));
      location.reload();
      return new Promise(() => undefined);
    }
  } catch { /* storage blocked: a reload loop couldn't be told apart, so don't reload */ }
  return Promise.resolve({ default: Empty });
}

// A page from its chunk, inside its own Suspense: on a cold visit only the page's own area waits, never the rail or
// the top bar around it.
function page<M, P extends object>(from: Chunk<M>, pick: (m: M) => ComponentType<P>) {
  const Lazy = lazy(() => {
    const m = from.now();
    return m ? settled({ default: pick(m) }) : from.get().then(m => ({ default: pick(m) }), missing<P>);
  });
  return function Page(props: P) { return <Suspense fallback={null}><Lazy {...props} /></Suspense>; };
}

const connections = chunk(() => import('./components/Connections'));
const brain = chunk(() => import('./components/Brain'));
const bots = chunk(() => import('./components/Bots'));
const ai = chunk(() => import('./components/AI'));
const actions = chunk(() => import('./components/Actions'));
const skills = chunk(() => import('./components/Skills'));
const scans = chunk(() => import('./components/Scans'));
const phone = chunk(() => import('./components/Phone'));
const notch = chunk(() => import('./components/NotchSettings'));
const profile = chunk(() => import('./components/Profile'));
const legal = chunk(() => import('./components/Legal'));

export const Connections = page(connections, m => m.Connections);
// House's device windows show a connector card when the hub isn't connected; this keeps Connections, its logos and
// the QR code out of the launch chunk.
export const Connector = page(connections, m => m.Connector);
export const BrainPage = page(brain, m => m.BrainPage);
export const BotsPage = page(bots, m => m.BotsPage);
export const AI = page(ai, m => m.AI);
export const Actions = page(actions, m => m.Actions);
export const Skills = page(skills, m => m.Skills);
export const Schedule = page(skills, m => m.Schedule);
export const Scans = page(scans, m => m.Scans);
export const Phone = page(phone, m => m.Phone);
export const NotchPage = page(notch, m => m.NotchPage);
export const ProfilePage = page(profile, m => m.ProfilePage);
export const LegalPage = page(legal, m => m.LegalPage);

// Warm-up: one chunk per idle moment, starting a second and a half after load, so it never competes with Home's first
// paint, a tap, or the few connections the event streams leave free. Most visited first.
const order = [connections, brain, bots, ai, actions, skills, scans, phone, notch, profile, legal];
const idle = (run: () => void) => { if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 2000 }); else setTimeout(run, 50); };
function warm(i = 0) {
  if (i < order.length) idle(() => void order[i].get().catch(() => undefined).then(() => warm(i + 1)));
}
const start = () => setTimeout(() => warm(), 1500);
if (document.readyState === 'complete') start(); else addEventListener('load', start, { once: true });
