import { useMemo, useState } from 'react';
import { api, type LearnedFact } from '../api';

// What Taurus picked up (owner, December 19, 2026: "make it remember everything", "Save on its own"). Every fact he
// keeps, newest first, by day: what he picked up on his own and what you told him to remember. Forget any of them; switch
// picking things up off at any time.

const dayOf = (iso: string) => {
  const d = new Date(iso), today = new Date();
  const y = new Date(); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
};

export function BrainLearned({ facts, on, onChange, onOpen }: { facts: LearnedFact[]; on: boolean; onChange: () => void; onOpen: (title: string) => void }) {
  const [shown, setShown] = useState(30);
  const [problem, setProblem] = useState('');
  const groups = useMemo(() => {
    const out: { day: string; items: LearnedFact[] }[] = [];
    for (const f of facts.slice(0, shown)) { const day = dayOf(f.at); const last = out.at(-1); if (last?.day === day) last.items.push(f); else out.push({ day, items: [f] }); }
    return out;
  }, [facts, shown]);
  const picked = facts.filter(f => f.by === 'auto').length;
  return <section className="learned" aria-labelledby="learned-h">
    <div className="learned-head">
      <div>
        <h2 id="learned-h">What Taurus keeps</h2>
        <p className="muted">{facts.length} things · {picked} picked up on his own, {facts.length - picked} you told him</p>
      </div>
      <label className="switch-label learned-switch"><input type="checkbox" role="switch" checked={on} onChange={e => api.setLearning(e.target.checked).then(onChange).catch(err => setProblem((err as Error).message))} /> Remember things on his own</label>
    </div>
    {problem && <p className="problem" role="alert">{problem}</p>}
    {facts.length === 0 ? <p className="muted learned-empty">Nothing yet. Talk to Taurus about your life and he keeps what matters, never passwords or codes.</p>
      : <ol className="learned-days">{groups.map(g => <li key={g.day}>
        <h3>{g.day}</h3>
        <ul className="learned-list">{g.items.map(f => <li key={f.id}>
          <span className="learned-time">{new Date(f.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span>
          <span className="learned-fact">{f.text}</span>
          <span className="learned-where">{f.by === 'auto' ? 'Picked up' : 'You told him'}{f.home && <> · <button type="button" className="text-button" onClick={() => onOpen(f.home!)}>{f.home}</button></>}</span>
          <button type="button" className="text-button learned-forget" onClick={() => api.forget(f.id).then(onChange).catch(err => setProblem((err as Error).message))} aria-label={`Forget: ${f.text}`}>Forget</button>
        </li>)}</ul>
      </li>)}</ol>}
    {facts.length > shown && <button type="button" className="text-button learned-more" onClick={() => setShown(n => n + 60)}>Show {Math.min(60, facts.length - shown)} more</button>}
  </section>;
}
