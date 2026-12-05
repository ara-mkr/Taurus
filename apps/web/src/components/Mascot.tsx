import { faceFor, faceMarks, type Face } from '../faces';

// Each bot's own little Taurus (November 24, 2026). The horns and eyes live in ../faces.ts; this draws them.
export { EYES, faceFor, faceMarks, hashOf, HORNS, type Face } from '../faces';

export function Mascot({ id, face, size = 24 }: { id: string; face?: Face; size?: number }) {
  const [horns, ...eyes] = faceMarks(face ?? faceFor(id));
  return <svg className="bot-mascot" viewBox="0 0 32 32" width={size} height={size} aria-hidden="true" focusable="false">
    <path d={horns.d} fill="none" stroke="currentColor" strokeWidth={horns.width} strokeLinecap="round" strokeLinejoin="round" />
    {eyes.map((m, i) => m.width ? <path key={i} d={m.d} fill="none" stroke="currentColor" strokeWidth={m.width} /> : <path key={i} d={m.d} fill="currentColor" />)}
  </svg>;
}

// Dark or light marks, whichever reads on the bot's colour.
export function inkOn(colour: string) {
  const m = /^#([\da-f]{6})$/i.exec(colour);
  if (!m) return 'var(--bg)';
  const n = parseInt(m[1], 16), lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.55 ? '#1E2A38' : '#F4F7FA';
}
