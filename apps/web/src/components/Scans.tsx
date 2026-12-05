import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, type Scan, type ScanSource, type ScansInfo } from '../api';

// Scans (owner, November 16, 2026: "make it so like a scan of whatever u want and u can set it make it default like a
// scan of ur emails and stuff to update ur schedule and looks for ur messages and constantly gives u updates"). Taurus reads
// the sources you pick every few minutes, on a free model, and tells you only what's new. Anything that would send a
// reply or change your calendar waits for your OK in Actions.

const sourceNames: Record<ScanSource, string> = { email: 'Email', calendar: 'Calendar', messages: 'Messages on this Mac', chat: 'Chat (Slack, Teams)' };
const blank: Partial<Scan> = { name: '', sources: ['email', 'calendar'], everyMinutes: 30, instruction: '', ai: 'free', on: true };
const blankWatch: Partial<Scan> = { name: '', jobWatch: { boards: [], roles: [] }, on: true };
const when = (iso: string) => new Date(iso).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const nonempty = (lines: string[]) => lines.map(line => line.trim()).filter(Boolean);

export function Scans() {
  const [info, setInfo] = useState<ScansInfo | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [edit, setEdit] = useState<Partial<Scan> | null>(null);
  const load = useCallback(() => api.scans().then(setInfo).catch(e => setError((e as Error).message)), []);
  useEffect(() => {
    void load();
    // New feed lines arrive while the page is open.
    const t = window.setInterval(() => void load(), 30_000);
    return () => window.clearInterval(t);
  }, [load]);

  const run = async (what: string, job: () => Promise<unknown>) => {
    setBusy(what); setError('');
    try {
      const next = await job();
      if (next && typeof next === 'object' && 'scans' in next) { setInfo(next as ScansInfo); if ((next as ScansInfo).error) setError((next as ScansInfo).error!); }
      else await load();
      return true;
    } catch (e) { setError((e as Error).message); return false; } finally { setBusy(''); }
  };
  const watch = edit?.jobWatch;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!edit) return;
    const input = watch ? { ...edit, jobWatch: { boards: nonempty(watch.boards), roles: nonempty(watch.roles) } } : edit;
    if (await run('save', () => api.saveScan(input))) setEdit(null);
  };
  const toggleSource = (s: ScanSource) => setEdit(x => x && { ...x, sources: x.sources?.includes(s) ? x.sources.filter(y => y !== s) : [...(x.sources ?? []), s] });
  const m = info?.messages;

  return <main id="main" tabIndex={-1} className="settings-page skills-page scans-page">
    <div className="page-head"><h1>Scans</h1></div>
    <p className="muted">Taurus checks the sources you pick in the background and posts new findings here. Inbox scans can draft replies and calendar changes for your review in Actions.</p>
    {error && <p className="problem" role="alert">{error}</p>}

    <section aria-labelledby="scans-h">
      <div className="section-row"><h2 id="scans-h">Your scans</h2>
        <div className="actions">
          <button type="button" className="text-button" onClick={() => setEdit({ ...blank })}>Add a scan</button>
          <button type="button" className="text-button" onClick={() => setEdit({ ...blankWatch })}>Add a job watch</button>
        </div>
      </div>
      {edit && <form className={`scan-edit skill-edit${watch ? ' job-watch-edit' : ''}`} onSubmit={save} aria-label={`${edit.id ? 'Edit' : 'New'} ${watch ? 'job watch' : 'scan'}`}>
        <label>Name<input type="text" required autoFocus maxLength={80} value={edit.name ?? ''} onChange={e => setEdit({ ...edit, name: e.target.value })} placeholder={watch ? 'Engineering internships' : 'Investor emails'} /></label>
        {watch ? <>
          <label>Job boards
            <textarea required rows={3} maxLength={3010} aria-describedby="watch-boards-help" value={watch.boards.join('\n')} onChange={e => setEdit({ ...edit, jobWatch: { ...watch, boards: e.target.value.split('\n') } })} />
          </label>
          <p className="muted" id="watch-boards-help">Add up to 10 Greenhouse, Lever or Ashby boards. Paste one link per line, or use a board ID like greenhouse:example.</p>
          <label>Role phrases
            <textarea required rows={3} maxLength={972} placeholder={'Embedded systems\nMechanical engineering\nInternship'} aria-describedby="watch-roles-help" value={watch.roles.join('\n')} onChange={e => setEdit({ ...edit, jobWatch: { ...watch, roles: e.target.value.split('\n') } })} />
          </label>
          <p className="muted" id="watch-roles-help">Enter up to 12 phrases, one per line. Taurus checks once a day for postings that match any phrase in the title or employment type.</p>
        </> : <>
          <fieldset className="scan-sources"><legend>What to read</legend>
            {(info?.sources ?? ['email', 'calendar', 'messages', 'chat'] as ScanSource[]).map(s => <label key={s} className="check"><input type="checkbox" checked={Boolean(edit.sources?.includes(s))} onChange={() => toggleSource(s)} /> {sourceNames[s]}</label>)}
          </fieldset>
          <label>Every<span className="scan-every"><input type="number" min={5} max={1440} step={5} required value={edit.everyMinutes ?? 30} onChange={e => setEdit({ ...edit, everyMinutes: Number(e.target.value) })} /> minutes</span></label>
          <label>What Taurus should look for<textarea rows={3} maxLength={1000} value={edit.instruction ?? ''} onChange={e => setEdit({ ...edit, instruction: e.target.value })} placeholder="Anything from investors, and anything due this week" /></label>
          <label>Which AI<select value={edit.ai ?? 'free'} onChange={e => setEdit({ ...edit, ai: e.target.value === 'mine' ? 'mine' : 'free' })}>
            <option value="free">Taurus (free)</option>
            <option value="mine">The AI you picked for Ask</option>
          </select></label>
        </>}
        <div className="actions">
          <button type="submit" className="primary" disabled={busy === 'save' || (!watch && !edit.sources?.length)}>{busy === 'save' ? 'Saving' : 'Save'}</button>
          <button type="button" className="text-button" onClick={() => setEdit(null)}>Cancel</button>
        </div>
      </form>}
      <ul className="row-list">{info?.scans.map(s => <li key={s.id} className={s.jobWatch ? 'row job-watch-row' : 'row'}>
        <div className="row-main">
          <p className="strong">{s.name}</p>
          <p className="muted">{s.jobWatch
            ? `Job watch · daily · ${s.jobWatch.boards.length} ${s.jobWatch.boards.length === 1 ? 'board' : 'boards'}`
            : `${s.sources.map(x => sourceNames[x]).join(', ')} · every ${s.everyMinutes} minutes · ${s.ai === 'free' ? 'Taurus (free)' : 'your AI'}`}</p>
          {s.lastRunAt && <p className="muted">Last ran {when(s.lastRunAt)}: {s.lastNote}</p>}
          {s.lastError && <p className="problem">{s.lastError}</p>}
        </div>
        <label className="switch-label"><input type="checkbox" role="switch" checked={s.on} onChange={e => void run(s.id, () => api.saveScan({ id: s.id, on: e.target.checked }))} /><span className="sr-only">{s.name} on</span></label>
        <button type="button" className="text-button" disabled={busy === `run-${s.id}`} onClick={() => void run(`run-${s.id}`, () => api.runScan(s.id))}>{busy === `run-${s.id}` ? 'Scanning' : 'Run now'}</button>
        <span className="row-actions">
          <button type="button" className="text-button" onClick={() => setEdit({ ...s })}>Edit</button>
          {s.id !== 's-default' && <button type="button" className="text-button" onClick={() => { if (confirm(`Remove the scan “${s.name}”?`)) void run(s.id, () => api.removeScan(s.id)); }}>Remove</button>}
        </span>
      </li>)}</ul>
    </section>

    <section aria-labelledby="messages-h">
      <h2 id="messages-h">Messages on this Mac</h2>
      <p className="muted">Lets Taurus read your iMessages and texts, read-only, for scans and when you ask about them. He can’t send anything without your OK. Off until you switch it on.</p>
      {m && <>
        <label className="switch-label messages-switch"><input type="checkbox" role="switch" checked={m.on} onChange={e => void run('messages', () => api.setMessages(e.target.checked))} disabled={m.state === 'not-mac'} /> Read Messages</label>
        {m.state === 'ready' && <p>Taurus can read Messages{m.newest ? `. Newest message ${when(m.newest)}.` : '.'}</p>}
        {m.state === 'not-mac' && <p className="muted">{m.detail}</p>}
        {m.state === 'missing' && <p className="problem">{m.detail}</p>}
        {m.state === 'no-access' && <div className="messages-setup">
          <p className="problem">{m.detail} macOS keeps Messages private until you allow it once:</p>
          <ol>{m.steps?.map(step => <li key={step}>{step}</li>)}</ol>
          <p className="muted">Full Disk Access lets that app read any file on this Mac. Taurus itself only opens the Messages database, read-only.</p>
          <button type="button" disabled={busy === 'check'} onClick={() => void run('check', () => api.scans())}>{busy === 'check' ? 'Checking' : 'Check again'}</button>
        </div>}
      </>}
    </section>

    <section aria-labelledby="feed-h">
      <h2 id="feed-h">What Taurus noticed</h2>
      {info && info.feed.length === 0 && <p className="muted">Nothing yet. Switch a scan on, or press Run now.</p>}
      <ul className="row-list feed-list">{info?.feed.map(f => <li key={f.id} className="row feed-row">
        <div className="row-main">
          <p>{f.text}</p>
          <p className="muted">{when(f.at)}{f.source ? ` · ${f.source}` : ''}{f.url && <> · <a href={f.url} target="_blank" rel="noreferrer" aria-label={f.kind === 'job' ? `Open job: ${f.text}` : undefined}>{f.kind === 'job' ? 'Open job' : 'Open'}</a></>}{f.proposal && <> · <a href="#actions">Review in Actions</a></>}</p>
          {f.draft && <details><summary>Drafted reply</summary><p className="schedule-last">{f.draft}</p></details>}
        </div>
      </li>)}</ul>
    </section>
  </main>;
}
