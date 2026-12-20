# Build brief 2: redo the site the owner's way

Written by Claude for Antigravity, December 20, 2026, after the owner reviewed the first build. This replaces the parts of `BUILD_PROMPT.md` it contradicts. Stay on branch `claude/pen-site`, only change files in `apps/site/`, and do not commit.

The owner's verdict on build 1: the "walk through your day" idea and the Morning / Work / Out / Evening / Night bar are out. The Features page is "bombarded with cards". Some sections are walls of text while others say almost nothing. The headers are corny. The dark blue theme is wrong. Fix all of it.

## 1. Light only, black ink

- The site is **always the paper theme**. Delete the dark "blueprint" theme, the grid background, the theme toggle button and every `prefers-color-scheme: dark` rule. Set `<meta name="color-scheme" content="light">` so the browser never darkens it.
- The ink is **black ballpoint**, not blue:
  - `--page: #FBFAF6`, `--ink: #1B1B1F` (drawings, rules, outlines, leader lines, primary button fill)
  - `--text: #17171A`, `--text-2: #55555E`
  - `--signal: #C8312B` (red, only for "needs you now")
  - one quiet accent for links and focus only: `--accent: #1F3FA6`
- The drawings keep rendering through the CSS mask with `background: var(--ink)`, so they become black pen on paper. The colour drawings (`06-bots`, `07-swarm`, `bot-portraits`, the new `footer-wordmark`) stay as plain images.
- Check AA contrast again after the change.

## 2. Home: features, not a day

Remove the time labels (7:59, 8:30, ...), the sticky Morning / Work / Out / Evening / Night bar and its JavaScript, and every "day" wording. Home becomes a clean, consistent run of features, roughly in the order people meet them:

1. Hero
2. Approvals: you read the exact words first
3. Mail and calendar, with the meeting heads-up
4. Morning brief and to-dos
5. Bots: Taurus and the bots you make
6. Helpers: big jobs split across helpers on the web and your Mac
7. Voice: "Hey Taurus"
8. Lens
9. Brain
10. Rings and phone
11. Connections (teaser, links to connections.html)
12. Privacy: what Taurus won't do
13. Pricing teaser and download

**One consistent section format, used for every feature:**

- Left or right alternating on wide screens, stacked on phones.
- A short **plain headline**, 2 to 6 words, that names the thing or states the fact. No puns, no "Your Mac. Your yes.", no "Everything he knows about you...". Good: "You approve every message." "Bots for every job." "Talk to him." "Hold it up to the camera." "Notes you can open." Bad: anything clever.
- **One sentence of lead text, then 2 or 3 short bullet facts.** Every section has the same amount of text, give or take a line. Cut long paragraphs down; expand thin ones using facts from the current page and the code. Never invent features or numbers.
- **Visual: a real screenshot of the software is the main image** wherever one exists in `apps/site/shots/` (deck-approval, deck-bots, bots, brain, ring, phone-approval, phone-deck, phone-ring). Put it in a clean frame: a thin `var(--ink)` outline with a small offset, no shadow, rounded 10px. The pen drawing sits beside or slightly overlapping the corner of the screenshot, smaller, joined by one thin hand-drawn leader line. Where there is no screenshot (voice, Lens, to-dos), the drawing is the main image.
- Same vertical rhythm everywhere: about 120px between sections on desktop, 72px on phones. Remove the big empty gaps from build 1.
- At most one small doodle between sections, and only a few on the whole page.

## 3. Features page: no card wall

Replace the grid of cards with a **feature index that reads like a well-designed contents page**:

- A short intro line, then the features grouped into four groups: **Work for you** (approvals, mail and calendar, brief and to-dos), **Helpers** (bots, helpers, computer use), **Around you** (voice, Lens, phone and rings), **Yours** (Brain, privacy, connections).
- Each group: a group title, then a two-column list. Each row is a small ink drawing (about 72px), a feature name, one line of description and a "See it" link to the Home anchor. Rows are separated by a thin rule, not boxed.
- Between groups, one large real screenshot that fits that group (deck-approval, deck-bots, phone-deck, brain), full width of the content column, framed as above.

## 4. Connections page

- **Hero:** a headline, then 2 or 3 sentences that explain it in words: Taurus connects directly to the apps it supports, and reaches many more through Composio. Use the real numbers already on the current page (172 direct, 29 via Composio, 1,694 in Composio's catalog). Then the `11-connections-map` drawing.
- **A "how it connects" diagram in the pen style:** inline SVG, black ink lines. Taurus's mark on the left, a line to a box labelled "Direct connectors", and a second line to a box labelled "Composio" that fans out into many small lines ending in app marks. Plain labels, no paragraphs inside the diagram.
- **An app carousel:** a grid of about 12 slots, each showing one app mark from `marks.js` with its name under it. Every 2.5 seconds a few slots cross-fade (opacity 0 to 1 over 600ms) to a different app from `data.js`, at staggered times so they never all change together. Respect `prefers-reduced-motion` (no swapping, just a static set). Pure CSS and vanilla JavaScript, no libraries.
- **Below that, the full searchable list collapsed by default:** a search box and a "Show all 200+" button. The full list only renders after a search or a click on that button.

## 5. Pricing page: five plans

Five plans in a row on desktop (scroll sideways on phones, or stack), each a clean paper slip with the same structure: name, price, one-line who it's for, 4 to 6 short bullets, one button.

| Plan | Price | For |
|---|---|---|
| Free | $0 | Trying Taurus on one Mac |
| Starter | $8 a month | One person, everyday mail and calendar |
| Pro | $20 a month | Mark it "Most popular". People who hand him real work |
| Max | $85 a month | Heavy use: many bots and helpers |
| Enterprise | Talk to us | Teams with admin and security needs |

Fill the bullets from what Taurus actually does: approvals, connections, bots, helpers and cursors, voice, Lens, phone rings, Brain. Scale the limits up by plan (more bots, more helpers at once, more connections, priority models). Do not promise anything Taurus can't do (no SSO or SOC 2 claims). Put `<!-- OWNER-PRICING: plan limits are a proposal; confirm before publishing -->` above the table and a quiet note under it: "Prices are in US dollars. Taurus is in private testing; plans start when it's public." The buttons say "Join the waitlist", except Enterprise, which says "Contact us". Both are `href="#"` with `<!-- VERIFY: link -->`.

Also add a three-plan pricing teaser near the end of Home (Free, Pro, Max) linking to pricing.html.

## 6. A new footer on every page

- A full-width footer: the image `pen/footer-wordmark.webp` (Claude is drawing it: the word TAURUS sketched huge in pen, the big Taurus asleep on top of the letters, and tiny coloured Tauruses living inside the letters) centred and as large as the page width allows (max 1100px wide), as a plain `<img>` with good alt text.
- Under it, four short columns of links: Product (Features, Pricing, Download), Connect (Connections, AI, iPhone), Taurus (README and licences links that already exist), Legal (keep what's there). Then one small line: "Taurus is a personal build in private testing."
- Until `pen/footer-wordmark.webp` exists, show nothing in its place (no broken image icon): use `onerror="this.remove()"`.

## 7. Copy fixes

- **Remove every corny header**, in all pages. Plain names and facts only.
- **Brain is out of date.** Replace "Anything else he picks up waits until you tap Add." with: "He also saves lasting facts from your own messages on his own, never from emails, web pages or anything someone else wrote, and never passwords or codes. Each one shows up in the Brain, where you can delete it." (Source: `apps/server/src/autolearn.ts`.)
- **Morning brief** is at 8:00 (`apps/server/src/morning.ts`). Say 8:00, not 7:59.
- Every other claim stays as verified on the current site. Keep the existing `VERIFY` comments.

## 8. Drawings

- `pen/05-todos.webp` is being redrawn by Claude so the list faces the reader. Keep using the same file name; don't edit it.
- Keep every drawing's `aria-label`, updated where its meaning changed.

## Quality bar

Same as before: AA contrast, 390px and 1440px with no sideways scroll except the pricing row on phones, no external requests, nothing under 13px, the site readable with JavaScript off (the carousel just shows its first set). Update `apps/site/README.md`. When done, list every file you changed and take screenshots of Home, Features, Connections and Pricing at 1440px and 390px. Do not commit.
