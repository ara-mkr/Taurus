import { useEffect, useState } from 'react';
import { api, type Portrait } from '../api';

// The book of you (owner, December 19, 2026: "make the second brain part rlly good so thr agenmt can read u like a book
// like a real assistent"). Taurus's portrait of the owner, written only from what he has learned: a headline, six short
// chapters read one at a time like pages, the traits he sees with what each is based on, the people in the owner's
// life, and the questions he still has, each one a tap away from being answered.

const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  return m < 2 ? 'just now' : m < 60 ? `${m} minutes ago` : m < 1440 ? `${Math.round(m / 60)} hour${Math.round(m / 60) === 1 ? '' : 's'} ago` : new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

export function BrainPortrait({ onAsk, onOpen, people }: { onAsk: (q: string) => void; onOpen: (title: string) => void; people: Set<string> }) {
  const [p, setP] = useState<Portrait | null>(null);
  const [facts, setFacts] = useState(0);
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { api.portrait().then(r => { setP(r.portrait); setFacts(r.facts); }).catch(e => setProblem((e as Error).message)).finally(() => setLoaded(true)); }, []);
  const rewrite = async () => {
    setBusy(true); setProblem('');
    try { const r = await api.rewritePortrait(); setP(r.portrait); setFacts(r.facts); if (!r.portrait) setProblem('Taurus needs to know a few things about you first.'); }
    catch (e) { setProblem((e as Error).message); } finally { setBusy(false); }
  };
  const chapters = p?.chapters ?? [];
  const at = chapters[page];
  const move = (by: number) => setPage(n => (n + by + chapters.length) % chapters.length);

  if (!loaded) return <section className="atlas atlas-empty" aria-busy="true"><p className="muted">Opening your book.</p></section>;
  if (!p) return <section className="atlas atlas-empty" aria-labelledby="atlas-h">
    <p className="atlas-kicker">Taurus’s picture of you</p>
    <h2 id="atlas-h" className="display atlas-headline">Still getting to know you.</h2>
    <p className="atlas-lede">Every time you talk to Taurus he keeps what matters: the people in your life, how you work, what you like. Once he knows a few things, he writes them up here, like a book about you, and reads it before every answer.</p>
    <div className="atlas-do">
      <button type="button" className="primary" onClick={() => onAsk('Interview me so you get to know me. One question at a time, and remember what I say.')}>Let him interview you</button>
      {facts >= 3 && <button type="button" className="text-button" disabled={busy} onClick={() => void rewrite()}>{busy ? 'Writing' : `Write it from the ${facts} things he knows`}</button>}
    </div>
    {problem && <p className="problem" role="alert">{problem}</p>}
  </section>;

  return <section className="atlas" aria-labelledby="atlas-h">
    <div className="atlas-top">
      <p className="atlas-kicker">Taurus’s picture of you</p>
      <p className="atlas-meta">Written from {p.facts} things he knows · {ago(p.at)} · <button type="button" className="text-button" disabled={busy} onClick={() => void rewrite()}>{busy ? 'Rewriting' : 'Rewrite'}</button></p>
    </div>
    <h2 id="atlas-h" className="display atlas-headline">{p.headline || 'You, so far.'}</h2>

    <div className="atlas-book">
      <ol className="atlas-chapters" aria-label="Chapters">
        {chapters.map((c, i) => <li key={c.id}>
          <button type="button" aria-current={i === page ? 'true' : undefined} onClick={() => setPage(i)}>
            <span className="atlas-num">{String(i + 1).padStart(2, '0')}</span>{c.title}{!c.text && <span className="sr-only"> (nothing yet)</span>}
          </button>
        </li>)}
      </ol>
      <article className="atlas-page" aria-live="polite" key={at?.id}>
        <p className="atlas-page-num">Chapter {page + 1} of {chapters.length}</p>
        <h3 className="display atlas-page-title">{at?.title}</h3>
        {at?.text ? <p className="atlas-text">{at.text}</p>
          : <p className="atlas-text atlas-unknown">Taurus doesn’t know this part of you yet. <button type="button" className="text-button" onClick={() => onAsk(`Ask me about ${at?.title.toLowerCase().replace(/^your /, 'my ').replace(/^you’re /, 'I’m ')}, one question at a time, and remember what I say.`)}>Tell him</button></p>}
        <div className="atlas-turn">
          <button type="button" className="text-button" onClick={() => move(-1)} aria-label="Previous chapter">Previous</button>
          <span className="atlas-dots" aria-hidden="true">{chapters.map((c, i) => <i key={c.id} className={i === page ? 'on' : c.text ? '' : 'blank'} />)}</span>
          <button type="button" className="text-button" onClick={() => move(1)} aria-label="Next chapter">Next</button>
        </div>
      </article>
      <aside className="atlas-traits" aria-labelledby="atlas-traits-h">
        <h3 id="atlas-traits-h">What he notices</h3>
        {p.traits.length ? <dl>{p.traits.map(t => <div key={t.trait}><dt>{t.trait}</dt><dd>{t.evidence}</dd></div>)}</dl> : <p className="muted">Nothing yet.</p>}
      </aside>
    </div>

    <div className="atlas-bottom">
      <section className="atlas-people" aria-labelledby="atlas-people-h">
        <h3 id="atlas-people-h">Your people</h3>
        {p.people.length ? <ul>{p.people.map(x => <li key={x.name}>
          {people.has(x.name.toLowerCase()) ? <button type="button" className="text-button atlas-person" onClick={() => onOpen(x.name)}>{x.name}</button> : <span className="atlas-person">{x.name}</span>}
          <span className="atlas-rel">{x.relation}</span>
          {x.note && <span className="atlas-note">{x.note}</span>}
        </li>)}</ul> : <p className="muted">Nobody yet. Mention someone and Taurus keeps them.</p>}
      </section>
      <section className="atlas-gaps" aria-labelledby="atlas-gaps-h">
        <h3 id="atlas-gaps-h">He’s wondering</h3>
        {p.gaps.length ? <ul>{p.gaps.map(g => <li key={g}><span>{g}</span><button type="button" className="text-button" onClick={() => onAsk(`You wanted to know: “${g}” Ask me that, and remember my answer.`)}>Answer</button></li>)}</ul> : <p className="muted">No open questions.</p>}
      </section>
    </div>
    {problem && <p className="problem" role="alert">{problem}</p>}
  </section>;
}
