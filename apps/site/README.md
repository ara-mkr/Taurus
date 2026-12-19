# Taurus website

A static page: `index.html`, `site.css`, `site.js`, no build step and no libraries. It makes no outside requests at all:
the typeface is served from `fonts/` and every picture from `shots/`. Not deployed; publishing it is the owner's call.

- **Preview:** `python3 -m http.server 5321 --bind 127.0.0.1 --directory apps/site`, then open http://127.0.0.1:5321.
- **Typeface:** Mona Sans by GitHub, `fonts/MonaSansVF.woff2`, the unmodified variable webfont from release v2.0.27
  (width 75 to 125, weight 200 to 900, optical size). SIL Open Font License 1.1: `licenses/MonaSans-OFL-1.1.txt`, credited
  in `NOTICE`. Headlines use it wide and heavy; reading text at normal width. A metric-matched fallback face keeps the
  swap from moving anything.
- **Pictures:** everything in `shots/` is the real app with fictional data and a fixed clock (Tuesday 3 November 2026,
  9:48 AM in New York), taken by `apps/web/tests/site-shots.spec.ts`. Every API call is answered in that spec and every
  other host is refused, so nothing personal can appear. The commands to retake and convert them are at the top of the
  spec. Desktop pictures are 2880x1800 plus a 1600-wide copy; phone pictures 1170x2532 plus an 800-wide copy.
- **Connection list:** `data.js` and `composio-catalog.json` are generated from `apps/server` by
  `node scripts/site-data.mjs`. It lists only apps Taurus reads (not AI providers or Twilio and ntfy). Run it after
  adding a connector.
- **Structure:** the name, then the Deck rises with a reply to Dana waiting for approval; the exact words of that reply,
  lit word by word; what Taurus won't do (daylight); the Deck pulling back from Taurus to show his bots, then helpers;
  "Hey Taurus", the clap and his ten voices; the Brain; the page rings (red floods the window, then the real ring
  screen); the phone; Lens; the drifting wall of app names and the search; privacy (daylight); builds.
- **Motion:** a scene is a tall section with a sticky pin. `site.js` sets `--p` (0 to 1) on each scene near the screen,
  `on`/`now` on `[data-at]` steps, `lit` on words, `now` on one voice, `--r`/`full` on the ring and `--rise` on the hero;
  `site.css` turns those into transforms and opacity. The wheel scrolls with weight (a mouse wheel about 11% of the
  remaining distance per frame, a trackpad 30%). Keyboard, scrollbar, find-in-page and touch scrolling stay native.
  Nothing runs once the page stops moving or while the tab is hidden. Reduce Motion, JavaScript off, and windows under
  540 px tall show every scene in its finished state.
- **Copy:** every claim was checked against the code on 2026-12-19. The Lens section is marked `VERIFY-LENS` and was
  checked against `claude/swarm-lens` (d53b7e9); check it again if Lens changes before it merges.
