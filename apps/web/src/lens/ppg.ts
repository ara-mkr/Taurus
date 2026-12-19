// Lens fingertip pulse (December 18, 2026): contact photoplethysmography from the camera. Pure functions, written from
// the maths (RBJ biquads, zero-phase filtering, a band-limited DFT, peak intervals). Finger presence thresholds
// (red ≥ 60, red share ≥ 0.5) and the quality gate follow @sontakey/ppg-js defaults (MIT); no code was copied.
export type Sample = { t: number; r: number; g: number; b: number; clip: number };

export const fingerOn = (s: Pick<Sample, 'r' | 'g' | 'b'>) => s.r >= 60 && s.r / (s.r + s.g + s.b + 1e-6) >= 0.5;

export function frameStats(d: Uint8ClampedArray | Uint8Array) {
  let r = 0, g = 0, b = 0, clip = 0, n = 0;
  for (let i = 0; i + 3 < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; if (d[i] >= 250) clip++; n++; }
  return { r: r / n, g: g / n, b: b / n, clip: clip / n };
}

type BQ = [number, number, number, number, number];
const biquad = (kind: 'lp' | 'hp', f0: number, fs: number, Q = Math.SQRT1_2): BQ => {
  const w = (2 * Math.PI * f0) / fs, c = Math.cos(w), al = Math.sin(w) / (2 * Q), a0 = 1 + al;
  const bb = kind === 'lp' ? [(1 - c) / 2, 1 - c, (1 - c) / 2] : [(1 + c) / 2, -(1 + c), (1 + c) / 2];
  return [bb[0] / a0, bb[1] / a0, bb[2] / a0, (-2 * c) / a0, (1 - al) / a0];
};
const run = (x: Float64Array, [b0, b1, b2, a1, a2]: BQ) => {
  const y = new Float64Array(x.length); let x1 = x[0], x2 = x[0], y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
  return y;
};
/** Zero-phase 0.7-3.5 Hz band-pass (42-210 bpm): forward and backward over a reflect-padded signal. */
export function bandpass(x: Float64Array, fs: number, lo = 0.7, hi = 3.5) {
  const p = Math.min(x.length - 2, Math.round(fs)), n = x.length, padded = new Float64Array(n + 2 * p);
  padded.set(x, p);
  for (let i = 0; i < p; i++) { padded[i] = 2 * x[0] - x[p - i]; padded[n + p + i] = 2 * x[n - 1] - x[n - 2 - i]; }
  const hp = biquad('hp', lo, fs), lp = biquad('lp', hi, fs), once = (v: Float64Array) => run(run(v, hp), lp);
  const back = once(padded).reverse();
  return once(back).reverse().slice(p, p + n);
}
export function resample(ts: number[], vs: number[], fs: number) {
  const n = Math.floor((ts[ts.length - 1] - ts[0]) * fs) + 1, out = new Float64Array(Math.max(0, n)); let j = 0;
  for (let i = 0; i < n; i++) {
    const t = ts[0] + i / fs;
    while (j < ts.length - 2 && ts[j + 1] < t) j++;
    const a = Math.min(1, Math.max(0, (t - ts[j]) / (ts[j + 1] - ts[j] || 1)));
    out[i] = vs[j] + (vs[j + 1] - vs[j]) * a;
  }
  return out;
}
export function spectrumPeak(x: Float64Array, fs: number, lo = 0.7, hi = 3.5, df = 0.01) {
  const n = x.length, w = x.map((v, i) => v * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1))));
  let best = lo, bp = -1, total = 0; const P: number[] = [], F: number[] = [];
  for (let f = lo; f <= hi + 1e-9; f += df) {
    let re = 0, im = 0; const k = (2 * Math.PI * f) / fs;
    for (let i = 0; i < n; i++) { re += w[i] * Math.cos(k * i); im -= w[i] * Math.sin(k * i); }
    const p = re * re + im * im; P.push(p); F.push(f); total += p;
    if (p > bp) { bp = p; best = f; }
  }
  let sig = 0; for (let i = 0; i < F.length; i++) if (Math.abs(F[i] - best) <= 0.1 || Math.abs(F[i] - 2 * best) <= 0.1) sig += P[i];
  return { f0: best, snrDb: 10 * Math.log10(sig / Math.max(1e-12, total - sig)) };
}
export function peaks(y: Float64Array, fs: number, bpmHint: number) {
  const gap = Math.max(Math.round(0.33 * fs), Math.round((0.6 * 60 * fs) / bpmHint));
  const sd = Math.sqrt(y.reduce((a, v) => a + v * v, 0) / y.length), out: number[] = [];
  for (let i = 1; i < y.length - 1; i++) if (y[i] > y[i - 1] && y[i] >= y[i + 1] && y[i] > 0.3 * sd) {
    const den = y[i - 1] - 2 * y[i] + y[i + 1], at = i + (den ? (0.5 * (y[i - 1] - y[i + 1])) / den : 0), prev = out[out.length - 1];
    if (prev === undefined || i - prev >= gap) out.push(at); else if (y[i] > y[Math.round(prev)]) out[out.length - 1] = at;
  }
  return out;
}
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };

export interface PulseReading { bpm: number | null; spread: number; level: 'good' | 'fair' | 'poor'; reason: string; waveform: Float64Array }
/** Analyse the last 12 s of samples (call about once a second). No number unless the gate passes. */
export function analyse(buf: Sample[], fs = 30): PulseReading | null {
  if (buf.length < 2) return null;
  const end = buf[buf.length - 1].t, win = buf.filter(s => s.t >= end - 12);
  if (win.length < 2 || end - win[0].t < 8) return null;
  const ts = win.map(s => s.t), red = resample(ts, win.map(s => s.r), fs), grn = resample(ts, win.map(s => s.g), fs);
  const fr = bandpass(red, fs), fg = bandpass(grn, fs);
  const acdc = (f: Float64Array, raw: Float64Array) => Math.sqrt(f.reduce((a, v) => a + v * v, 0) / f.length) / (raw.reduce((a, v) => a + v, 0) / raw.length || 1);
  const green = acdc(fg, grn) > 1.2 * acdc(fr, red);
  const y = (green ? fg : fr).map(v => -v), perfusion = acdc(green ? fg : fr, green ? grn : red); // more blood is darker, so beats are dips
  const { f0, snrDb } = spectrumPeak(y, fs);
  const pk = peaks(y, fs, f0 * 60), ibi = pk.slice(1).map((p, i) => ((p - pk[i]) * 1000) / fs).filter(v => v >= 300 && v <= 1500);
  const m = median(ibi), good = ibi.filter(v => Math.abs(v - m) <= 0.25 * m), hrIbi = 60000 / median(good.slice(-8));
  const cands = [f0, 2 * f0, f0 / 2].filter(c => c >= 0.7 && c <= 3.5).map(c => c * 60);
  const hrFft = cands.reduce((a, c) => (Math.abs(c - hrIbi) < Math.abs(a - hrIbi) ? c : a), cands[0]);
  const agree = Math.abs(hrIbi - hrFft) / hrFft, clip = median(win.map(s => s.clip));
  const spread = good.length > 2 ? Math.round(Math.abs(60000 / Math.min(...good.slice(-8)) - 60000 / Math.max(...good.slice(-8))) / 2) : 99;
  let reason = '';
  if (clip > 0.05) reason = 'Too bright: press lighter or move the light back a little.';
  else if (perfusion < 0.002) reason = 'The pulse is too faint. More light behind your finger, and keep it still.';
  else if (good.length < 8 || good.length < 0.8 * ibi.length) reason = 'The beats weren’t regular enough to measure. Keep still.';
  else if (!(agree <= 0.25)) reason = 'The signal is noisy. Keep still and press lightly.';
  const level = reason ? 'poor' : agree <= 0.05 && snrDb > 0 ? 'good' : 'fair';
  return { bpm: reason ? null : Math.round(hrIbi), spread: Math.min(spread, 20), level, reason, waveform: y };
}
