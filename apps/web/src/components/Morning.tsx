import { useEffect, useRef, useState } from 'react';
import { api, type MorningBrief, type MorningSettings } from '../api';
import { say, stopSpeaking } from '../speech';
import { toggleTodo, useTodos } from '../todos';
import { readVoice } from './Voice';
import '../styles/morning.css';

// The morning brief (owner, December 19, 2026: "it will giveu a morning brief read emails checks that shit sees ur
// calender sees messages sent and givesu a todo"; "8am on first open and push it to the phone"). The first time
// Taurus is opened after the brief time, the brief opens over everything: the day in a few sentences, what is waiting,
// and the day's to-dos, ticked off right here. Read aloud when spoken answers are on. Also opened from the to-do list
// ("Today's brief") and whenever a new brief arrives while Taurus is open.

export function openBrief() { window.dispatchEvent(new CustomEvent('taurus:open-brief')); }

export function Morning() {
  const [brief, setBrief] = useState<MorningBrief | null>(null);
  const [settings, setSettings] = useState<MorningSettings | null>(null);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const { todos } = useTodos();
  const close = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const check = () => api.morning().then(r => {
      setSettings(r.settings);
      if (r.brief) setBrief(r.brief);
      if (r.first && r.brief) { setShown(true); if (readVoice().speak) void say(`${r.brief.greeting} ${r.brief.summary}`); }
    }).catch(() => undefined);
    void check();
    const arrived = (e: Event) => { const b = (e as CustomEvent<MorningBrief>).detail; setBrief(b); setShown(true); };
    const open = () => { setShown(true); void check(); };
    window.addEventListener('focus', check);
    window.addEventListener('taurus:brief', arrived);
    window.addEventListener('taurus:open-brief', open);
    return () => { window.removeEventListener('focus', check); window.removeEventListener('taurus:brief', arrived); window.removeEventListener('taurus:open-brief', open); };
  }, []);

  useEffect(() => {
    if (!shown) return;
    close.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setShown(false); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [shown]);

  if (!shown) return null;
  const write = async () => {
    setBusy(true); setProblem('');
    try { const r = await api.writeMorning(); setBrief(r.brief); } catch (e) { setProblem((e as Error).message); } finally { setBusy(false); }
  };
  const change = (next: Partial<MorningSettings>) => api.saveMorning(next).then(r => setSettings(r.settings)).catch(e => setProblem((e as Error).message));
  const day = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const forToday = brief ? todos.filter(t => brief.todos.some(b => b.text === t.text)) : [];
  const others = todos.filter(t => !t.done && !forToday.includes(t));

  return <div className="morning-scrim" role="presentation" onClick={e => { if (e.target === e.currentTarget) setShown(false); }}>
    <section className="morning" role="dialog" aria-modal="true" aria-labelledby="morning-h">
      <header className="morning-head">
        <p className="morning-day">{day}</p>
        <button ref={close} type="button" className="text-button" onClick={() => { stopSpeaking(); setShown(false); }}>Close</button>
      </header>
      {brief ? <>
        <h2 id="morning-h" className="display morning-greeting">{brief.greeting}</h2>
        <p className="morning-summary">{brief.summary}</p>
        <div className="morning-grid">
          <div className="morning-sections">
            {brief.sections.map(s => <section key={s.title} className="morning-section">
              <h3>{s.title}</h3>
              <ul>{s.items.map((i, n) => <li key={n}>{i}</li>)}</ul>
            </section>)}
            {brief.cantRead.length > 0 && <p className="muted morning-cant">Couldn’t read: {brief.cantRead.map(c => c.split(':')[0]).join(', ')}. Reconnect in Settings, Connections.</p>}
          </div>
          <section className="morning-todos" aria-labelledby="morning-todo-h">
            <h3 id="morning-todo-h">To do today</h3>
            {forToday.length ? <ul className="morning-checks">{forToday.map(t => <li key={t.id} className={t.done ? 'done' : undefined}>
              <label><input type="checkbox" checked={t.done} onChange={() => void toggleTodo(t.id, !t.done)} /><span>{t.text}{t.why && <small>{t.why}</small>}</span></label>
            </li>)}</ul> : <p className="muted">Nothing new for today.</p>}
            {others.length > 0 && <p className="muted morning-more">{others.length} more on your list.</p>}
          </section>
        </div>
      </> : <>
        <h2 id="morning-h" className="display morning-greeting">No brief yet today</h2>
        <p className="morning-summary">{settings?.on ? `Taurus writes it at ${settings.time}.` : 'The morning brief is off.'}</p>
      </>}
      {problem && <p className="problem" role="alert">{problem}</p>}
      <footer className="morning-foot">
        <div className="morning-do">
          {brief && <button type="button" onClick={() => void say(`${brief.greeting} ${brief.summary} ${brief.todos.length ? `On your list: ${brief.todos.map(t => t.text).join('. ')}.` : ''}`)}>Read it to me</button>}
          <button type="button" className="text-button" disabled={busy} onClick={() => void write()}>{busy ? 'Writing' : brief ? 'Write it again' : 'Write it now'}</button>
        </div>
        {settings && <div className="morning-settings">
          <label>Brief at <input type="time" value={settings.time} onChange={e => void change({ time: e.target.value })} /></label>
          <label className="switch-label"><input type="checkbox" role="switch" checked={settings.on} onChange={e => void change({ on: e.target.checked })} /> Every morning</label>
          <label className="switch-label"><input type="checkbox" role="switch" checked={settings.push} onChange={e => void change({ push: e.target.checked })} /> Send to my phone</label>
          <label className="switch-label"><input type="checkbox" role="switch" checked={settings.headsUp} onChange={e => void change({ headsUp: e.target.checked })} /> Heads-up before meetings</label>
        </div>}
      </footer>
    </section>
  </div>;
}

// Ten minutes before a meeting: a quiet note in the corner for fifteen seconds.
export function HeadsUp() {
  const [line, setLine] = useState('');
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const on = (e: Event) => { setLine((e as CustomEvent<{ line: string }>).detail.line); clearTimeout(t); t = setTimeout(() => setLine(''), 15_000); };
    window.addEventListener('taurus:heads-up', on);
    return () => { window.removeEventListener('taurus:heads-up', on); clearTimeout(t); };
  }, []);
  return line ? <div className="heads-up" role="status"><span className="heads-up-label">Coming up</span>{line}<button type="button" className="text-button" onClick={() => setLine('')}>Dismiss</button></div> : null;
}
