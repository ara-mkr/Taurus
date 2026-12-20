# Build brief: the pen redesign of the Taurus site

Written by Claude for Antigravity, December 20, 2026. Delete this file once the new site is merged.

You are rebuilding the Taurus marketing site in `apps/site/` on the git branch `claude/pen-site`. Do not touch anything outside `apps/site/`. Do not commit; Claude reviews first.

## Read first

- `docs/25-pen-redesign.md`: the whole design (tokens table, rules, the "day with Taurus" section table, pages).
- `docs/11-design-rules.md`: copy rules (plain, specific, no exclamation marks, no "supercharge").
- The current `apps/site/index.html` and `apps/site/README.md`. The current page's copy was fact-checked against the code on Dec 19, 2026. **Reuse its claims and numbers word for word where you can. Do not invent features, numbers, prices or integrations.** Where a page needs a fact you can't find in the current site, write `<!-- VERIFY: what to check -->` and a short neutral placeholder.

## Assets (already made, do not regenerate)

`apps/site/pen/*.webp`, transparent backgrounds.

- **One-ink drawings** (Taurus in black pen): `00-character-sheet`, `01-hero`, `02-morning-brief`, `03-email`, `04-calendar`, `05-todos`, `08-voice`, `09-lens`, `10-computer-use`, `11-connections-map`, `12-brain`, `13-calls-you`, `14-iphone`, `15-health`, `16-privacy`, `17-night`, `doodles`, `empty-states`, `tab-icons`. Render them in the theme ink colour with CSS, not as plain images:
  `background: var(--ink); -webkit-mask: url(pen/NAME.webp) center/contain no-repeat; mask: url(pen/NAME.webp) center/contain no-repeat;` with `role="img"` and an `aria-label` that says what Taurus is doing. Give each box the drawing's aspect ratio (`aspect-ratio`) so nothing is squashed. Result: blue on paper in light mode, white on navy in dark mode.
- **Colour drawings** (keep their own colours, plain `<img>` with alt text): `06-bots`, `07-swarm`, `bot-portraits`.
- **Real screenshots** stay in `apps/site/shots/` (use the `-1600` / `-800` copies with `srcset`).

## Theme

Create `apps/site/pen.css`:

| Token | Light (paper) | Dark (blueprint) |
|---|---|---|
| `--page` | `#FBFAF6` | `#0E2A47` |
| `--ink` | `#1F3FA6` | `rgba(255,255,255,.92)` |
| `--text` | `#14204A` | `#F2F5FB` |
| `--text-2` | `#4A5680` | `#B9C6E0` |
| `--signal` | `#C8312B` | `#FF8A80` |

Switch by `prefers-color-scheme`, plus a theme toggle button in the header that sets `data-theme` on `<html>` and remembers it in `localStorage`. Dark mode gets a faint blueprint grid on the page background (white lines at about 12%, 15px minor and 60px major) with CSS gradients only.

No glass, blur, gradients on surfaces, drop shadows, emoji, pills, badges or icon fonts. Cards are "paper slips": flat, a 1px ink outline in light; a white hairline with small corner crop marks in dark. Never a card inside a card.

## Type

- Headings: Courier Prime (SIL OFL), self-hosted in `apps/site/fonts/`. Note its licence in the README.
- Body: the system stack (`-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif`), 17px.
- Little labels on drawings and the time labels: Caveat (SIL OFL), self-hosted.
- Nothing under 13px. No external requests at all.

## Pages

Separate HTML files sharing the same header and footer (copied, no build step): `index.html` (Home), `features.html`, `pricing.html`, `connections.html`, `ai.html`, `iphone.html`, `download.html`.

Header: the mark (`mark.svg`, coloured with the ink), then **Home · Features · Pricing · Connections · AI · iPhone**, then one primary button **Download for Mac** (links to `download.html`), then the theme toggle.

### Home: a day with Taurus

In this order. Each section: a small time label in Caveat, a headline that is a plain sentence, two or three short lines of body, the drawing, and where listed the real screenshot, joined to the drawing by a thin hand-drawn-looking ink leader line (inline SVG path, `stroke: var(--ink)`, 1.5px, slight curve, ends in a small dot). Alternate drawing left and right on wide screens; stack on phones.

1. **Hero:** `01-hero`. Headline and line from the current hero.
2. **7:59 Morning brief:** `02-morning-brief`. VERIFY the brief time against `apps/server`.
3. **8:30 You read the exact words first:** `03-email` + `shots/deck-approval`. Use the real Dana reply copy and the 15-minute expiry line.
4. **9:00 Calendar heads-up:** `04-calendar`. Meetings ring 10 minutes before (from the current phone section).
5. **10:00 To-dos:** `05-todos`. VERIFY.
6. **11:00 Taurus in the middle, his bots around him:** `06-bots` + `shots/deck-bots`, with the "Hey Ledger" copy.
7. **12:00 Big jobs go to helpers:** `07-swarm`, with the desk-lamps copy and the Esc line.
8. **13:00 "Hey Taurus":** `08-voice`. "Or Yo Taurus. Or clap twice." Ten voices, Michael is the default.
9. **14:00 Lens:** `09-lens`. Keep the `VERIFY-LENS` note.
10. **15:00 On your Mac, in apps you allow:** `10-computer-use`. Reuse the helper click-and-type copy and the apps it skips.
11. **16:00 From Gmail to Canva:** `11-connections-map` (wide), link to `connections.html`.
12. **17:00 Everything he knows about you, in plain notes:** `12-brain` + `shots/brain`.
13. **18:00 When it can't wait, he rings:** `13-calls-you` + `shots/ring`. VIP and quiet-hours copy from the current site.
14. **19:00 Then your phone:** `14-iphone` + `shots/phone-*`, the pairing copy.
15. **21:00 Health:** `15-health`. VERIFY what health data is actually shown.
16. **23:00 What Taurus won't do / Your Mac. Your yes.:** `16-privacy`. The five won't-do items exactly as on the current site.
17. **Night:** `17-night`, a short goodnight line and the Download for Mac button.

A sticky bar under the header on Home reads **Morning · Work · Out · Evening · Night** and underlines the part in view (IntersectionObserver). Between some sections put **one** small doodle cut from `doodles.webp` (use `mask-size`/`mask-position` to show one cell of the 4 by 3 grid), never more than one per screen.

The drawings never animate. Respect `prefers-reduced-motion`. Everything must read with JavaScript off (the sticky bar and theme toggle may need JS).

### Other pages

- **features.html:** a grid of every Home section as a paper slip: small drawing, one line, link to its anchor on Home.
- **connections.html:** `11-connections-map` on top, then the existing `data.js` list and search, each app a paper slip with its existing brand mark next to the name.
- **ai.html:** which AI models Taurus can use and what stays on the Mac. Only claims already on the current site or in `apps/server` model config; VERIFY the rest.
- **iphone.html:** `14-iphone`, the phone screenshots, the pairing and ring copy from the current site, `tab-icons` as a small strip.
- **pricing.html:** pricing is not decided. A plain note, "Taurus is a personal build, not public yet.", with `17-night`, and `<!-- VERIFY-PRICING -->`.
- **download.html:** the current builds copy (Apple silicon, personal build) and Gatekeeper first-open steps marked VERIFY.

Use `empty-states` and `bot-portraits` where they fit (for example the bots section on features.html).

## Quality bar

- WCAG AA contrast in both themes; alt text or aria-label on every drawing.
- Works at 390px and 1440px wide with no horizontal scroll.
- Lighthouse performance and accessibility at least 90; no external requests.
- Update `apps/site/README.md` for the new structure. Remove `site.css` and `site.js` only if nothing references them any more.

When done, list every file you created or changed. Do not commit.
