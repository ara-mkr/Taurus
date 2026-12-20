// "Taurus is working here" on the window of a Mac app a helper drives (December 20, 2026, like Chrome's "is being
// debugged" bar, in Taurus's style). Pure HTML builders, no Electron, so tests can render and check them. The bar's
// Stop is a link to taurus-stop:now, which hands.ts catches before any navigation happens.

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const colourOk = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : '#ECEBE6');

export function workingBar(who: string, colour: string, app: string, width: number) {
  const c = colourOk(colour);
  return `<div style="display:flex;align-items:center;gap:10px;margin:4px auto;width:max-content;max-width:${Math.round(width - 8)}px;padding:6px 6px 6px 16px;border-radius:12px;background:rgba(11,12,14,.96);color:#F2F1EC;box-shadow:0 0 0 1px rgba(255,255,255,.12),0 0 0 2px ${c}99">` +
    `<b style="font-weight:650;white-space:nowrap">Taurus is working here</b>` +
    `<span style="padding:1px 8px 2px;border-radius:7px;background:${c};color:#0B0C0E;font-size:13px;white-space:nowrap">${escapeHtml(who)}</span>` +
    `<span style="color:#B9B8B1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">in ${escapeHtml(app)} · Esc</span>` +
    `<a href="taurus-stop:now" style="margin-left:4px;padding:5px 16px;border-radius:8px;background:#F2F1EC;color:#0B0C0E;text-decoration:none;cursor:default">Stop</a></div>`;
}

export const workingFrame = (colour: string) => `<div style="position:absolute;inset:0;border-radius:12px;box-shadow:inset 0 0 0 3px ${colourOk(colour)}"></div>`;
