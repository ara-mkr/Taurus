import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent } from 'react';
import { BOT_COLOURS, isMadeBot, makeBot, MAX_CURSORS, profileOf, removeBot, ROLES, stateNames, tellBot, timeOf, updateBot, useBots, type Bot, type BotLine, type Profile, type RoleId } from '../bots';
import { Logo } from './Logo';
import { EYES, faceFor, HORNS, inkOn, Mascot, type Face } from './Mascot';

// Bots (owner, November 23, 2026: "a new tab on the left called Bots, and then u see a list of all the bots and like the
// openmaus ui of the entire chat with each bot"). Left, every bot working for you this session, live ones first, each
// with its last line and its status in a word; right, one bot's whole history the way the owner's OpenMausBot shows a chat:
// compact rows for each step ("✓ did this"), long runs of steps folded under "Worked for 3 min", answers and findings as
// cards, your own messages on the right, and a message box at the bottom. Messages go to Taurus; about a helper, they ask
// Taurus about that helper (helpers take their jobs only from him). History comes from bots.ts and lasts this session.

const alone: Bot = { id: 'taurus', name: 'Taurus', role: 'Chief of staff', colour: 'var(--ink)', state: 'idle', doing: 'Standing by.', live: true, lines: [] };
const idFromHash = () => decodeURIComponent(location.hash.replace(/^#bots\/?/, '')) || 'taurus';
const took = (from: string, to: string) => { const s = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000)); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`; };

function Avatar({ bot, size = 34 }: { bot: Bot; size?: number }) {
  return <span className={`bots-avatar ${bot.id === 'taurus' ? 'is-taurus' : ''}`} style={{ '--c': bot.colour, '--s': `${size}px`, ...(bot.id === 'taurus' ? {} : { color: inkOn(bot.colour) }) } as CSSProperties} aria-hidden="true">
    {bot.id === 'taurus' ? <Logo height={Math.round(size * 0.5)} /> : <Mascot id={bot.id} face={bot.face} size={Math.round(size * 0.72)} />}
  </span>;
}

// Steps in a row stay together; anything said (an answer, a finding, your message) stands on its own.
type Group = { kind: 'work'; lines: BotLine[] } | { kind: 'say'; line: BotLine };
const said = (l: BotLine) => l.kind === 'you' || l.kind === 'reply' || l.kind === 'result';
function grouped(lines: BotLine[]): Group[] {
  const out: Group[] = [];
  for (const l of lines) {
    if (said(l)) { out.push({ kind: 'say', line: l }); continue; }
    const last = out.at(-1);
    if (last?.kind === 'work') last.lines.push(l); else out.push({ kind: 'work', lines: [l] });
  }
  return out;
}
const mark = (l: BotLine) => l.kind === 'fail' ? '✕' : l.running ? '•' : l.kind === 'thought' ? '…' : '✓';

function Steps({ lines }: { lines: BotLine[] }) {
  return <ul className="bots-steps">{lines.map((l, i) => <li key={`${l.ref ?? ''}${i}`} className="bots-step" data-kind={l.kind} data-running={l.running || undefined}>
    <span className="bots-mark" aria-hidden="true">{mark(l)}</span><span className="bots-step-text">{l.text}</span><time dateTime={l.at}>{timeOf(l.at)}</time>
  </li>)}</ul>;
}

function Work({ lines, last }: { lines: BotLine[]; last: boolean }) {
  if (lines.length <= 3) return <Steps lines={lines} />;
  // A long run folds away, like OpenMausBot's "Worked for 9m 44s"; the latest run stays open.
  return <details className="bots-worked" open={last}>
    <summary>Worked for {took(lines[0].at, lines.at(-1)!.at)}, {lines.length} steps</summary>
    <Steps lines={lines} />
  </details>;
}

// A bot's profile (owner, November 24, 2026: "each bot has its own profile like name, role, color u can customize face u
// can customize"): name, role, colour, and a face from the owner's sheets, any of 15 horns with any of 6 eyes.
type Draft = Omit<Profile, 'id'>;
const blank = (n: number): Draft => ({ name: '', roleId: 'general', job: '', colour: BOT_COLOURS[n % BOT_COLOURS.length], face: faceFor(`new-${Date.now()}`) });
function ProfileForm({ start, label, submit, onSubmit, onCancel, onRemove, withJob = true }: { start: Draft; label: string; submit: string; onSubmit: (d: Draft) => void; onCancel: () => void; onRemove?: () => void; withJob?: boolean }) {
  const [d, setD] = useState<Draft>(start);
  const set = (p: Partial<Draft>) => setD(x => ({ ...x, ...p }));
  const face = (p: Partial<Face>) => setD(x => ({ ...x, face: { ...x.face, ...p } }));
  const ink = inkOn(d.colour);
  return <form className="bots-new-form bot-profile" aria-label={label} onSubmit={e => { e.preventDefault(); if (d.name.trim() || d.job.trim()) onSubmit(d); }}>
    <div className="bot-profile-top">
      <span className="bots-avatar" style={{ '--c': d.colour, '--s': '56px', color: ink } as CSSProperties} aria-hidden="true"><Mascot id="preview" face={d.face} size={40} /></span>
      <label>Name<input value={d.name} onChange={e => set({ name: e.target.value })} placeholder="Inbox Zero" maxLength={40} autoFocus /></label>
    </div>
    <label>Role<select value={d.roleId} onChange={e => set({ roleId: e.target.value as RoleId })}>
      {ROLES.map(r => <option key={r.id} value={r.id}>{r.name}: {r.about}</option>)}
    </select></label>
    <fieldset className="bot-swatches"><legend>Colour</legend>
      {BOT_COLOURS.map(c => <button key={c} type="button" className="bot-swatch" style={{ background: c }} aria-label={c} aria-pressed={d.colour === c} onClick={() => set({ colour: c })} />)}
      <label className="bot-swatch custom" title="Any colour"><span className="sr-only">Any colour</span><input type="color" value={d.colour} onChange={e => set({ colour: e.target.value })} /></label>
    </fieldset>
    <fieldset className="bot-faces"><legend>Horns</legend>
      {HORNS.map((h, i) => <button key={h.name} type="button" className="bot-face-pick" aria-label={h.name} title={h.name} aria-pressed={d.face.horn === i} onClick={() => face({ horn: i })}><Mascot id="h" face={{ horn: i, eyes: d.face.eyes }} size={28} /></button>)}
    </fieldset>
    <fieldset className="bot-faces"><legend>Eyes</legend>
      {EYES.map((e, i) => <button key={e.name} type="button" className="bot-face-pick" aria-label={e.name} title={e.name} aria-pressed={d.face.eyes === i} onClick={() => face({ eyes: i })}><Mascot id="e" face={{ horn: d.face.horn, eyes: i }} size={28} /></button>)}
    </fieldset>
    {withJob && <label>What should it do?<textarea rows={3} value={d.job} onChange={e => set({ job: e.target.value })} placeholder="Go through my inbox and tell me what needs a reply today" maxLength={200} /></label>}
    <div className="bots-new-actions">
      <button type="submit" className="primary" disabled={!d.name.trim() && !d.job.trim()}>{submit}</button>
      <button type="button" onClick={onCancel}>Cancel</button>
      {onRemove && <button type="button" className="text-button danger" onClick={onRemove}>Delete bot</button>}
    </div>
  </form>;
}

export function BotsPage({ onAsk, pending }: { onAsk: (question: string) => void; pending: boolean }) {
  const all = useBots();
  const bots = all.length ? all : [alone];
  const [chosen, setChosen] = useState(idFromHash);
  useEffect(() => {
    const follow = () => { if (location.hash.startsWith('#bots')) setChosen(idFromHash()); };
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, []);
  const bot = bots.find(b => b.id === chosen) ?? bots[0];
  const [draft, setDraft] = useState('');
  const timeline = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (timeline.current) timeline.current.scrollTop = timeline.current.scrollHeight;
  }, [bot.id, bot.lines.length]);
  const groups = grouped(bot.lines);
  const mine = isMadeBot(bot.id);
  const busy = mine ? bot.state === 'working' : pending;
  const send = (e?: FormEvent) => {
    e?.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    if (mine) tellBot(bot.id, text).catch(() => undefined);
    else onAsk(bot.id === 'taurus' ? text : `About ${bot.name} (${bot.role}${bot.where ? `, on ${bot.where}` : ''}): ${text}`);
    setDraft('');
  };
  // A new bot: a profile and a job, then it starts (owner, November 23, 2026: "in bots u cant create a new bot").
  const [making, setMaking] = useState(false);
  // Which bot's profile is open; moving to another bot closes it.
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = editingId === bot.id;
  const setEditing = (on: boolean) => setEditingId(on ? bot.id : null);
  const mineCount = bots.filter(b => isMadeBot(b.id)).length;
  const create = (d: Draft) => {
    const id = makeBot(d);
    setMaking(false);
    location.hash = `#bots/${encodeURIComponent(id)}`;
  };
  const inUse = bots.reduce((t, b) => t + (isMadeBot(b.id) ? b.cursors ?? 0 : 0), 0);
  const working = bots.filter(b => b.live && b.state === 'working').length;
  const profile = mine ? profileOf(bot.id) : undefined;
  const enter = (e: KeyboardEvent<HTMLTextAreaElement>) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };

  return <main id="main" tabIndex={-1} className="bots deck-look" data-thread={location.hash.startsWith('#bots/') || undefined}>
    <nav className="deck-win bots-list" aria-label="Bots">
      <header className="bots-list-head">
        <div className="bots-list-top">
          <h2>Bots</h2>
          {!making && <button type="button" className="primary" onClick={() => setMaking(true)}>New bot</button>}
        </div>
        <p className="bots-tally">{bots.length} {bots.length === 1 ? 'bot' : 'bots'}, {working} working</p>
      </header>
      {making && <div className="bots-new"><ProfileForm start={blank(mineCount)} label="New bot" submit="Make bot" onSubmit={create} onCancel={() => setMaking(false)} /></div>}
      <ul>
        {bots.map(b => { const last = b.lines.at(-1); return <li key={b.id}>
          <a className="bots-item" href={`#bots/${encodeURIComponent(b.id)}`} aria-current={b.id === bot.id ? 'page' : undefined}>
            <Avatar bot={b} />
            <span className="bots-item-text"><strong>{b.name}</strong><span>{last?.text ?? b.doing}</span></span>
            <span className="bots-item-meta"><span className="bots-state" data-state={b.state}>{stateNames[b.state]}</span>{last && <time dateTime={last.at}>{timeOf(last.at)}</time>}</span>
          </a>
        </li>; })}
      </ul>
      <footer className="bot-pool" role="group" aria-label="Helper cursors">
        {inUse > 0 && <div className="bot-pool-bar" aria-hidden="true">{bots.filter(b => isMadeBot(b.id) && (b.cursors ?? 0) > 0).map(b => <span key={b.id} style={{ width: `${((b.cursors ?? 0) / inUse) * 100}%`, background: b.colour }} />)}</div>}
        <p>{inUse > 0 ? `${inUse} helper cursors in use. ` : ''}Bots you make share helper cursors while they work, up to {MAX_CURSORS} each.</p>
      </footer>
    </nav>

    <section className="deck-win bots-chat" aria-labelledby="bots-name">
      <a className="button bots-back" href="#bots">All bots</a>
      <header className="bots-head">
        <Avatar bot={bot} size={44} />
        <div><h1 id="bots-name" className="display">{bot.name}</h1>
          <p className="bots-sub"><span className="bots-role">{bot.role}</span>. <span className="bots-state" data-state={bot.state}>{stateNames[bot.state]}</span>{bot.where ? ` on ${bot.where}` : ''}{mine && bot.cursors ? `, with ${bot.cursors} helper cursors` : ''}.</p>
          {mine && bot.job && <p className="bots-job">{bot.job}</p>}</div>
        {mine && !editing && <button type="button" className="bots-edit" onClick={() => setEditing(true)}>Edit profile</button>}
      </header>
      {mine && editing && profile && <div className="bots-editor"><ProfileForm key={bot.id} start={profile} label={`Edit ${bot.name}`} submit="Save" onSubmit={d => { updateBot(bot.id, d); setEditing(false); }} onCancel={() => setEditing(false)}
        onRemove={() => { if (confirm(`Delete ${bot.name}? Its chat goes too.`)) { removeBot(bot.id); setEditing(false); location.hash = '#bots'; } }} /></div>}
      <div className="bots-timeline" ref={timeline} role="log" aria-label={`Everything ${bot.name} did`} tabIndex={0}>
        {bot.frame && <figure className="bots-screen"><img src={bot.frame} alt={bot.where ? `What ${bot.name} sees on ${bot.where}` : `What ${bot.name} sees`} draggable={false} />
          <figcaption>Live{bot.where ? ` · ${bot.where}` : ''}</figcaption></figure>}
        {groups.length ? groups.map((g, i) => g.kind === 'work' ? <Work key={`w${i}`} lines={g.lines} last={i === groups.length - 1 || i === groups.length - 2} />
          : <article key={`s${i}`} className={`bots-say is-${g.line.kind}`} aria-label={g.line.kind === 'you' ? 'You' : bot.name}>
            <p>{g.line.text}</p><time dateTime={g.line.at}>{g.line.kind === 'you' ? 'You' : g.line.kind === 'result' ? 'Found' : bot.name} · {timeOf(g.line.at)}</time>
          </article>)
          : <p className="bots-empty">{bot.id === 'taurus' ? 'Ask Taurus anything below. Every step he takes shows here as it happens.'
            : mine ? `Give ${bot.name} a job below. Every step it takes shows here as it happens.` : `Every step ${bot.name} takes shows here as it happens.`}</p>}
      </div>
      <form className="bots-composer" onSubmit={send}>
        <label className="sr-only" htmlFor="bots-message">{bot.id === 'taurus' ? 'Message Taurus' : mine ? `Message ${bot.name}` : `Ask Taurus about ${bot.name}`}</label>
        <textarea id="bots-message" rows={1} value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={enter}
          placeholder={bot.id === 'taurus' ? 'Message Taurus' : mine ? `Message ${bot.name}` : `Ask Taurus about ${bot.name}`} />
        <button type="submit" className="primary" disabled={!draft.trim() || busy}>Send</button>
      </form>
    </section>
  </main>;
}
