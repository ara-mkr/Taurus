import { useCallback, useEffect, useRef, useState } from 'react';
import { describe, nearestName, robustColour, settle, type Lin } from '../lens/colour';
import { analyse, fingerOn, frameStats, type PulseReading, type Sample } from '../lens/ppg';
import type { LensMode } from '../lens/modes';
import '../styles/lens.css';

// Lens (owner, December 18, 2026: "make it be able to look at ur camera ... spot the exact color when u put the object
// rlly close ... seeing ur heart rate from ... ur finger up to the camera"). The camera is on only while this page is on
// screen and visible; every reading is worked out here, in memory, and nothing is stored or sent. "Ask Taurus" sends
// the reading as text, and only when tapped.
const MODES: { id: LensMode; label: string }[] = [{ id: 'colour', label: 'Colour' }, { id: 'pulse', label: 'Pulse' }, { id: 'scan', label: 'Scan' }];

const problems: Record<string, string> = {
  NotAllowedError: 'The camera is blocked for this page, or it needs a tap first. Tap Turn on the camera, or allow it in the browser’s site settings.',
  NotFoundError: 'I can’t find a camera.',
  NotReadableError: 'Another app is using the camera.',
};
type Detector = { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string; format: string }[]> };

export function Lens({ mode, onAsk }: { mode: LensMode; onAsk: (question: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [on, setOn] = useState(false);
  const [problem, setProblem] = useState('');
  const [torch, setTorch] = useState<boolean | null>(null);
  const insecure = !window.isSecureContext || !navigator.mediaDevices?.getUserMedia;

  const stop = useCallback(() => { stream.current?.getTracks().forEach(t => t.stop()); stream.current = null; if (video.current) video.current.srcObject = null; setOn(false); setTorch(null); }, []);
  const start = useCallback(async () => {
    if (insecure || stream.current) return;
    setProblem('');
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
      if (document.hidden) { s.getTracks().forEach(t => t.stop()); return; }
      stream.current = s;
      const v = video.current; if (v) { v.srcObject = s; await v.play().catch(() => undefined); }
      const caps = s.getVideoTracks()[0]?.getCapabilities?.() as { torch?: boolean } | undefined;
      setTorch(caps?.torch ? false : null);
      setOn(true);
    } catch (e) { setProblem(problems[(e as DOMException).name] ?? `The camera didn’t start: ${(e as Error).message}`); }
  }, [insecure]);

  // On while the page is on screen: it starts with the tap that opened Lens and stops when the tab hides or Lens closes.
  useEffect(() => {
    const first = window.setTimeout(() => void start(), 0);
    const vis = () => { if (document.hidden) stop(); };
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('pagehide', stop);
    return () => { window.clearTimeout(first); document.removeEventListener('visibilitychange', vis); window.removeEventListener('pagehide', stop); stop(); };
  }, [start, stop]);

  const flip = async (want: boolean) => {
    const track = stream.current?.getVideoTracks()[0];
    if (!track) return;
    try { await track.applyConstraints({ advanced: [{ torch: want } as MediaTrackConstraintSet] }); setTorch(want); } catch { setTorch(null); }
  };

  return <main className="lens" id="main" tabIndex={-1} aria-label="Lens">
    <div className="lens-stage">
      {insecure ? <p className="lens-problem">The camera needs a secure page. On your phone over plain Wi-Fi it can’t open; use Taurus on your Mac.</p>
        : <video ref={video} className="lens-video" playsInline muted aria-label="What the camera sees" />}
      {!insecure && !on && <div className="lens-off">
        {problem && <p className="lens-problem">{problem}</p>}
        <button type="button" className="primary" onClick={() => void start()}>Turn on the camera</button>
      </div>}
      {on && mode !== 'scan' && <span className={`lens-reticle ${mode}`} aria-hidden="true" />}
    </div>
    <section className="lens-panel" aria-label={`${MODES.find(m => m.id === mode)?.label} readout`}>
      <nav className="lens-modes" aria-label="Lens modes">
        {MODES.map(m => <a key={m.id} href={`#lens/${m.id}`} aria-current={m.id === mode ? 'page' : undefined}>{m.label}</a>)}
      </nav>
      {mode === 'colour' && <ColourMode video={video} on={on} onAsk={onAsk} />}
      {mode === 'pulse' && <PulseMode video={video} on={on} onAsk={onAsk} torch={torch} onTorch={flip} />}
      {mode === 'scan' && <ScanMode video={video} on={on} />}
      <p className="lens-privacy">{on ? 'The camera is on while Lens is open. Nothing is saved or sent.' : 'The camera is off.'}</p>
    </section>
  </main>;
}

// One small canvas per mode, read on every new video frame (requestVideoFrameCallback where the browser has it).
function useFrames(video: React.RefObject<HTMLVideoElement | null>, on: boolean, size: number, side: number, each: (data: Uint8ClampedArray, t: number) => void) {
  const cb = useRef(each);
  useEffect(() => { cb.current = each; });
  useEffect(() => {
    const v = video.current;
    if (!on || !v) return;
    const canvas = document.createElement('canvas'); canvas.width = size; canvas.height = size;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    if (!g) return;
    let alive = true, handle = 0;
    const rvfc = 'requestVideoFrameCallback' in v;
    const tick = (now: number, meta?: { captureTime?: number; expectedDisplayTime?: number }) => {
      if (!alive) return;
      if (v.videoWidth) {
        const s = Math.min(v.videoWidth, v.videoHeight) * side;
        g.drawImage(v, (v.videoWidth - s) / 2, (v.videoHeight - s) / 2, s, s, 0, 0, size, size);
        cb.current(g.getImageData(0, 0, size, size).data, (meta?.captureTime ?? meta?.expectedDisplayTime ?? now) / 1000);
      }
      handle = rvfc ? v.requestVideoFrameCallback(tick) : requestAnimationFrame(t => tick(t));
    };
    handle = rvfc ? v.requestVideoFrameCallback(tick) : requestAnimationFrame(t => tick(t));
    return () => { alive = false; if (rvfc) v.cancelVideoFrameCallback(handle); else cancelAnimationFrame(handle); };
  }, [video, on, size, side]);
}

function ColourMode({ video, on, onAsk }: { video: React.RefObject<HTMLVideoElement | null>; on: boolean; onAsk: (q: string) => void }) {
  const recent = useRef<Lin[]>([]);
  const [shown, setShown] = useState<{ colour: Lin; steady: boolean; busy: boolean } | null>(null);
  const [frozen, setFrozen] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [copied, setCopied] = useState('');
  const last = useRef(0);
  useFrames(video, on && !frozen, 48, 0.2, (data, t) => {
    const r = robustColour(data);
    if (!r) return;
    recent.current = [...recent.current.slice(-13), r.colour];
    if (t - last.current < 0.15) return;
    last.current = t;
    const s = settle(recent.current);
    if (s) setShown({ ...s, busy: r.spread > 0.04 });
  });
  const d = shown ? describe(shown.colour) : null, name = shown ? nearestName(shown.colour) : null;
  const copy = (text: string) => { void navigator.clipboard?.writeText(text).then(() => { setCopied(text); window.setTimeout(() => setCopied(''), 1500); }).catch(() => undefined); };
  const freeze = () => { setFrozen(f => !f); if (!frozen && d) setHistory(h => [d.hex, ...h.filter(x => x !== d.hex)].slice(0, 8)); };
  return <div className="lens-readout">
    {!d || !name ? <p className="lens-coach">{on ? 'Hold something close, about a hand’s width away, so it fills the circle.' : 'Turn on the camera to read a colour.'}</p> : <>
      <div className="lens-swatch-row">
        <span className="lens-swatch" style={{ background: d.hex }} aria-hidden="true" />
        <div>
          <p className="lens-big">{d.hex}</p>
          <p className="lens-name">{name.close ? '≈ ' : 'Closest named colour: '}{name.name}</p>
        </div>
      </div>
      <dl className="lens-values">
        <div><dt>RGB</dt><dd>{d.rgb.join(' ')}</dd></div>
        <div><dt>HSL</dt><dd>{d.hsl[0]}° {d.hsl[1]}% {d.hsl[2]}%</dd></div>
        <div><dt>OKLCH</dt><dd>{d.css.oklch.slice(6, -1)}</dd></div>
      </dl>
      <p className="lens-coach" aria-live="polite">{frozen ? 'Frozen.' : shown?.busy ? 'Several colours here; this is the middle one.' : shown?.steady ? 'Steady.' : 'Hold still.'}</p>
      <div className="lens-actions">
        <button type="button" onClick={freeze}>{frozen ? 'Unfreeze' : 'Freeze'}</button>
        <button type="button" onClick={() => copy(d.hex)}>{copied === d.hex ? 'Copied' : 'Copy hex'}</button>
        <button type="button" onClick={() => copy(d.css.oklch)}>{copied === d.css.oklch ? 'Copied' : 'Copy OKLCH'}</button>
        <button type="button" onClick={() => onAsk(`My camera reads a colour of about ${d.hex} (${d.css.oklch}), close to ${name.name}. What could I pair it with?`)}>Ask Taurus about this</button>
      </div>
      {history.length > 0 && <ul className="lens-history" aria-label="Colours this visit">{history.map(h => <li key={h}><button type="button" onClick={() => copy(h)} aria-label={`Copy ${h}`}><span style={{ background: h }} aria-hidden="true" />{h}</button></li>)}</ul>}
    </>}
    <p className="lens-note">Camera colour, approximate: the camera adjusts its own white balance. On a Mac, turn off Studio Light in the menu-bar camera icon.</p>
  </div>;
}

function PulseMode({ video, on, onAsk, torch, onTorch }: { video: React.RefObject<HTMLVideoElement | null>; on: boolean; onAsk: (q: string) => void; torch: boolean | null; onTorch: (on: boolean) => void }) {
  const buf = useRef<Sample[]>([]);
  const since = useRef(0);
  const [finger, setFinger] = useState(false);
  const [reading, setReading] = useState<PulseReading | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const lastRun = useRef(0);
  const wave = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (torch === false) onTorch(true); }, [torch, onTorch]);
  useFrames(video, on, 32, 0.4, (data, t) => {
    const s = frameStats(data), present = fingerOn(s);
    if (!present) { if (buf.current.length) { buf.current = []; setReading(null); setElapsed(0); } setFinger(false); return; }
    if (!buf.current.length) since.current = t;
    buf.current.push({ t, ...s });
    if (buf.current.length > 900) buf.current.shift();
    setFinger(true);
    if (t - lastRun.current < 1) return;
    lastRun.current = t;
    setElapsed(Math.round(t - since.current));
    const r = analyse(buf.current);
    if (r) { setReading(r); draw(wave.current, r.waveform); }
  });
  const coach = !on ? 'Turn on the camera to measure.' : !finger ? (torch === null ? 'Cover the camera with your fingertip and shine a light, like a phone torch, through it from behind.' : 'Cover the camera and the light with your fingertip. Press lightly.')
    : !reading ? `Keep still. Measuring, ${elapsed} s.` : reading.reason || `Keep still. ${elapsed} s.`;
  return <div className="lens-readout">
    {reading?.bpm != null ? <p className="lens-big">{reading.bpm}<span className="lens-unit"> bpm ±{reading.spread}</span></p> : <p className="lens-big lens-dim" aria-hidden="true">--</p>}
    {reading?.bpm != null && <p className="lens-name">{reading.level === 'good' ? 'Good signal' : 'Fair signal'} · {elapsed} s</p>}
    <canvas ref={wave} className="lens-wave" width={600} height={90} aria-hidden="true" />
    <p className="lens-coach" aria-live="polite">{coach}</p>
    <div className="lens-actions">
      {torch !== null && <button type="button" onClick={() => onTorch(!torch)}>{torch ? 'Torch off' : 'Torch on'}</button>}
      {reading?.bpm != null && elapsed >= 20 && <button type="button" onClick={() => onAsk(`My camera estimated my pulse at about ${reading.bpm} bpm (±${reading.spread}, ${reading.level} signal, ${elapsed} s from my fingertip). This is an estimate, not a medical reading.`)}>Ask Taurus about this</button>}
    </div>
    <p className="lens-note">An estimate from your camera, not a medical reading. Turn off Studio Light, Center Stage and Reactions in the Mac’s menu-bar camera icon while measuring.</p>
  </div>;
}

function draw(c: HTMLCanvasElement | null, y: Float64Array) {
  const g = c?.getContext('2d'); if (!c || !g || y.length < 2) return;
  const tail = y.slice(-180), max = Math.max(...tail.map(Math.abs)) || 1;
  g.clearRect(0, 0, c.width, c.height);
  g.strokeStyle = getComputedStyle(c).color; g.lineWidth = 2; g.beginPath();
  tail.forEach((v, i) => { const x = (i / (tail.length - 1)) * c.width, yy = c.height / 2 - (v / max) * (c.height / 2 - 4); if (i) g.lineTo(x, yy); else g.moveTo(x, yy); });
  g.stroke();
}

function ScanMode({ video, on }: { video: React.RefObject<HTMLVideoElement | null>; on: boolean }) {
  const [hit, setHit] = useState<{ text: string; format: string } | null>(null);
  const BD = (window as { BarcodeDetector?: new (o?: { formats: string[] }) => Detector }).BarcodeDetector;
  const missing = !BD;
  useEffect(() => {
    if (!BD) return;
    const v = video.current;
    if (!on || !v) return;
    const detector = new BD();
    let busy = false;
    const timer = window.setInterval(() => {
      if (busy || !v.videoWidth) return;
      busy = true;
      detector.detect(v).then(found => { if (found[0]) setHit({ text: found[0].rawValue, format: found[0].format }); }).catch(() => undefined).finally(() => { busy = false; });
    }, 150);
    return () => window.clearInterval(timer);
  }, [video, on, BD]);
  let link: URL | null = null;
  try { if (hit && /^https?:\/\//i.test(hit.text)) link = new URL(hit.text); } catch { link = null; }
  return <div className="lens-readout">
    {missing ? <p className="lens-coach">This browser has no barcode reader built in. Use Chrome on your Mac or Android.</p>
      : !hit ? <p className="lens-coach">{on ? 'Point the camera at a QR code or barcode.' : 'Turn on the camera to scan.'}</p> : <>
        <p className="lens-name">{hit.format.replace(/_/g, ' ')}</p>
        <p className="lens-scan-text">{hit.text}</p>
        <div className="lens-actions">
          {link && <a className="button" href={link.href} target="_blank" rel="noopener noreferrer">Open {link.hostname}</a>}
          <button type="button" onClick={() => void navigator.clipboard?.writeText(hit.text).catch(() => undefined)}>Copy</button>
          <button type="button" onClick={() => setHit(null)}>Scan another</button>
        </div>
      </>}
    <p className="lens-note">Links open only when you tap them.</p>
  </div>;
}
