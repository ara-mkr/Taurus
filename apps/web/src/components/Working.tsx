import { useEffect, useState } from 'react';
import type { StopFrom, WorkState } from '../../../server/src/types';

// "Taurus is working" (December 20, 2026: "make it obvious, everywhere at once, when Taurus is working on the owner's
// computer"). The dashboard reads the same `work` event on /api/ring/stream as the notch, the bar on the window Taurus
// drives and the iPhone, so all of them show one job and clear together. Stop here stops it everywhere.

export type { WorkState } from '../../../server/src/types';
type Listener = (s: WorkState) => void;
const listeners = new Set<Listener>();
let latest: WorkState = { now: null, last: null, seq: 0 };
let following = false;

function take(next: WorkState) {
  // An older message never replaces a newer one.
  if (next.seq < latest.seq) return;
  latest = next;
  for (const fn of listeners) fn(latest);
}

// The page's one ring stream (useRing in Ringing.tsx) passes the `work` events on; opening another would take one of
// the six connections a page gets to Taurus, and a Stop could wait behind them.
function follow() {
  if (following) return;
  following = true;
  window.addEventListener('taurus:work', event => take((event as CustomEvent<WorkState>).detail));
  // On every (re)connect the server sends its current state first; a restarted server counts from 0 again.
  window.addEventListener('taurus:work-reconnect', () => { latest = { ...latest, seq: 0 }; });
}

export function useWork(): WorkState {
  const [state, setState] = useState(latest);
  useEffect(() => {
    follow();
    listeners.add(setState);
    return () => { listeners.delete(setState); };
  }, []);
  return state;
}

export async function stopWork(from: StopFrom = 'app') {
  const r = await fetch('/api/work/stop', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'x-taurus': '1' }, body: JSON.stringify({ from }) });
  const data = await r.json().catch(() => ({})) as { work?: WorkState; error?: string };
  if (!r.ok || !data.work) throw new Error(data.error ?? 'Taurus didn’t stop.');
  take(data.work);
}

// The helper's name on its own colour, like the tag on its cursor (docs/11-design-rules.md: colour is identity there).
export function HelperTag({ name, colour }: { name: string; colour: string }) {
  return <span className="work-tag" style={{ background: colour }}>{name}</span>;
}

export const whereWords = (s: WorkState['now']) => !s ? '' : s.kind === 'swarm' ? `${s.helpers ?? 'Several'} helpers out${s.where ? `, one on ${s.where}` : ''}` : s.where ? `in ${s.where}` : s.kind === 'app' ? 'in an app' : 'in its browser';

// The strip across the top of the dashboard, while a job runs.
export function WorkingStrip() {
  const { now } = useWork();
  const [stopping, setStopping] = useState('');
  const [error, setError] = useState('');
  if (!now) return null;
  const stop = async () => {
    setStopping(now.id); setError('');
    try { await stopWork('app'); } catch (e) { setError((e as Error).message); } finally { setStopping(''); }
  };
  return <div className="working-strip" role="status" aria-live="polite">
    <span className="working-title">Taurus is working</span>
    <span className="working-job" title={now.job}>{now.job}</span>
    {now.helper && <HelperTag name={now.helper.name} colour={now.helper.colour} />}
    <span className="working-where">{whereWords(now)}</span>
    {error && <span className="working-error">{error}</span>}
    <button type="button" className="working-stop" onClick={() => void stop()} disabled={stopping === now.id}>{stopping === now.id ? 'Stopping' : 'Stop'}</button>
  </div>;
}

// Over Taurus's own browser in the Browser panel: the window Taurus drives says so, with the same Stop.
export function BrowserWorking() {
  const { now } = useWork();
  if (!now || now.kind !== 'browser') return null;
  return <div className="browser-working" style={{ ['--helper' as string]: now.helper?.colour ?? '#ECEBE6' }}>
    <span><b>Taurus is working here</b>{now.helper ? ` · ${now.helper.name}` : ''}</span>
    <button type="button" className="working-stop" onClick={() => void stopWork('bar').catch(() => undefined)}>Stop</button>
  </div>;
}
