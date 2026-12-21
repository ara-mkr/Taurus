# Taurus website

A static multi-page site in `apps/site/` with no build step, no libraries and no external requests. Fonts live in
`fonts/`, pen drawings in `pen/`, real screenshots in `shots/`, and connection data in `data.js`, `marks.js` and
`composio-catalog.json`. Not deployed; publishing it is the owner's call.

- **Preview:** `python3 -m http.server 5321 --bind 127.0.0.1 --directory apps/site`, then open http://127.0.0.1:5321.
- **Pages:**
  - `index.html` — Home: hero, then each feature in one of two rhythms (copy beside a large drawing, or a showcase where
    the drawing sits on the edge of a full-width real screenshot), two full-bleed paper bands, a 3-plan pricing teaser and
    a closing call to action. No rules between sections.
  - `features.html` — Contents-page index in four groups, each row linking to its own detail page.
  - `features/*.html` — One detail page per feature (approvals, mail-and-calendar, brief-and-todos, bots, helpers, voice,
    lens, brain, phone, privacy): what it does, how it works step by step, screenshots, drawing, limits and privacy, next step.
  - `connections.html` — Map, "How it connects" diagram, cross-fading app carousel and the searchable directory.
  - `pricing.html` — Five plans (Free, Starter $8, Pro $20, Max $85, Enterprise). Limits are marked `OWNER-PRICING`.
  - `ai.html`, `iphone.html`, `download.html` — AI options, Taurus on iPhone, the Mac download and first-open steps.
  - `waitlist.html` — The waitlist form and Contact us. See "Waitlist" below.
- **Waitlist:** `pen.js` posts `{ email, plan, note }` as JSON to `WAITLIST_ENDPOINT` (empty by default). While it is
  empty, the form opens a prefilled email to the address in the form's `data-email` (`hello@example.com`, a placeholder
  marked `OWNER` in `waitlist.html`). Pricing buttons link to `waitlist.html?plan=…` to preselect the plan.
- **Motion:** sections fade and rise 12px as they enter (IntersectionObserver plus CSS transitions), screenshots ease in
  and lift on hover, buttons and plan cards lift on hover, and screenshots open in a lightbox on click. Without JavaScript
  or with Reduce Motion everything is static and visible; a screenshot link then opens the full image.
- **Meta:** every page has a title, description, Open Graph and Twitter tags, `og.png` (1200×630) and
  `apple-touch-icon.png`. `og:image` is relative until the site has a domain (marked `OWNER`).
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
    their real colours. Every page footer includes `pen/footer-wordmark.webp` (1185×514, exported at quality 95 from `design/pen/drawings/18-footer-wordmark.png` with no resampling), shown no wider than its own pixel width.
- **Screenshots (`shots/`):** the real app with fictional data and a fixed clock (Tuesday 3 November 2026, 9:48 AM in
  New York), taken by `apps/web/tests/site-shots.spec.ts`. Served with `srcset` (`-1600` / full for desktop; `-800` /
  full for phone).
- **Connections (`data.js`, `marks.js`, `composio-catalog.json`):** `data.js` and `composio-catalog.json` are generated
  from `apps/server` by `node scripts/site-data.mjs`. `marks.js` stores self-hosted brand marks extracted from Simple
  Icons (CC0) alongside the minimal drawn shapes from `apps/web/src/components/brandmarks.tsx`.
- **JavaScript (`pen.js`):** progressive enhancement only — header height sync, scroll reveal, screenshot lightbox,
  the waitlist form, the cross-fade app carousel on `connections.html` (respects `prefers-reduced-motion`), and the
  collapsed-by-default directory search. Every page
  reads cleanly with JavaScript disabled.
- **Copy verification:** Brain copy updated to match `apps/server/src/autolearn.ts`; morning brief time updated to 8:00
  (`apps/server/src/morning.ts`). Existing `VERIFY` comments (`VERIFY-LENS`, AI model IDs, iPhone tab strip, Gatekeeper/version)
  and `OWNER-PRICING` comments remain in place for review before publishing.
