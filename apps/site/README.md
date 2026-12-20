# Taurus website

A static multi-page site in `apps/site/` with no build step, no libraries and no external requests. Fonts live in
`fonts/`, pen drawings in `pen/`, real screenshots in `shots/`, and connection data in `data.js`, `marks.js` and
`composio-catalog.json`. Not deployed; publishing it is the owner's call.

- **Preview:** `python3 -m http.server 5321 --bind 127.0.0.1 --directory apps/site`, then open http://127.0.0.1:5321.
- **Pages:**
  - `index.html` — Home: 13 consistent feature sections (plain headlines, one-sentence lead, 2–3 short bullets, real framed screenshot with smaller companion drawing and leader line where a screenshot exists), plus a 3-plan pricing teaser (Free, Pro, Max).
  - `features.html` — Contents-page index in four rule-separated groups (**Work for you**, **Helpers**, **Around you**, **Yours**), separated by framed screenshots.
  - `connections.html` — Overview with `11-connections-map`, an inline black-ink SVG "How it connects" diagram, a 12-slot staggered cross-fade app carousel (static under `prefers-reduced-motion` and with JS off), and the searchable directory collapsed by default until you search or click **Show all 200+**.
  - `pricing.html` — Five proposed plans (**Free**, **Starter**, **Pro**, **Max**, **Enterprise**), horizontally scrollable on narrow viewports. Marked with `OWNER-PRICING` for review before publishing.
  - `ai.html` — What stays on the Mac vs what leaves, OpenRouter free models, existing plans, Ollama, custom OpenAI-compatible endpoints, and API-key providers.
  - `iphone.html` — Framed phone screenshots, `tab-icons` strip, ring escalation ladder, and QR pairing steps.
  - `download.html` — Build status and Gatekeeper first-open steps.
- **Theme:** Light paper theme only (`<meta name="color-scheme" content="light">`): `#FBFAF6` paper background, `#1B1B1F`
  black ballpoint ink, `#17171A` text, `#55555E` secondary text, `#C8312B` signal red (urgent rings only), and
  `#1F3FA6` quiet accent for links and focus rings. No dark mode, glass, blur, surface gradients, drop shadows, emoji,
  pills, badges or icon fonts. Screenshots sit in a rounded 10px frame with a thin offset `var(--ink)` outline.
- **Typefaces:**
  - **Courier Prime** (headings): SIL Open Font License 1.1 (`fonts/OFL-CourierPrime.txt`). Served from
    `fonts/CourierPrime-Regular.woff2`, `fonts/CourierPrime-Bold.woff2`, and `fonts/CourierPrime-Italic.woff2` (with
    `.ttf` fallback for Regular and Bold).
  - **Caveat** (drawing notes and labels): SIL Open Font License 1.1 (`fonts/OFL-Caveat.txt`). Served from
    `fonts/Caveat-VF.woff2` (with `fonts/Caveat-Variable.ttf` fallback).
  - **Body:** the system sans stack (`-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif`), 17px.
    Minimum text size is 13px.
  - `fonts/MonaSansVF.woff2` remains from the first site revision (SIL OFL 1.1 in `licenses/MonaSans-OFL-1.1.txt`).
- **Drawings (`pen/`):**
  - One-ink drawings (`00-character-sheet`, `01-hero` through `05-todos`, `08-voice` through `17-night`, `doodles`,
    `empty-states`, `tab-icons`) are transparent black-ink WebPs tinted in CSS with `background-color: var(--ink)` and
    `mask-image`, rendering in `#1B1B1F` black pen on paper. Each box sets an explicit `aspect-ratio`, `role="img"` and
    a descriptive `aria-label`. `05-todos.webp` uses the redrawn `619x677` checklist facing the reader.
  - Colour drawings (`06-bots`, `07-swarm`, `bot-portraits`, `footer-wordmark`) render as plain `<img>` elements to keep
    their real colours. Every page footer includes `pen/footer-wordmark.webp` with `onerror="this.remove()"`.
- **Screenshots (`shots/`):** the real app with fictional data and a fixed clock (Tuesday 3 November 2026, 9:48 AM in
  New York), taken by `apps/web/tests/site-shots.spec.ts`. Served with `srcset` (`-1600` / full for desktop; `-800` /
  full for phone).
- **Connections (`data.js`, `marks.js`, `composio-catalog.json`):** `data.js` and `composio-catalog.json` are generated
  from `apps/server` by `node scripts/site-data.mjs`. `marks.js` stores self-hosted brand marks extracted from Simple
  Icons (CC0) alongside the minimal drawn shapes from `apps/web/src/components/brandmarks.tsx`.
- **JavaScript (`pen.js`):** progressive enhancement only — header height sync, staggered cross-fade app carousel on
  `connections.html` (respects `prefers-reduced-motion`), and collapsed-by-default directory search/expand. Every page
  reads cleanly with JavaScript disabled.
- **Copy verification:** Brain copy updated to match `apps/server/src/autolearn.ts`; morning brief time updated to 8:00
  (`apps/server/src/morning.ts`). Existing `VERIFY` comments (`VERIFY-LENS`, AI model IDs, iPhone tab strip, Gatekeeper/version)
  and `OWNER-PRICING` comments remain in place for review before publishing.
