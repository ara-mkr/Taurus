# Taurus for iPhone: design research

December 2026. What the best AI assistant apps on iPhone do, what Taurus takes from them, and what it leaves.

## What the leaders do

| App | Navigation | Composer, voice, camera | Worth noting |
|---|---|---|---|
| **ChatGPT** (Nov 2026 redesign) | Sidebar removed. Bottom bar: Home, Dots (background agents), More; the bar is customisable | Pill composer; camera and photos behind `+`; voice at the right end | Old design still available as a setting: big redesigns need an escape hatch |
| **Claude** (Nov 2026 refresh, iOS 26) | Custom bottom tab bar: Chat, Projects, Code, Artifacts. Long-press a tab for recents | Message box is the visual focus; `+` holds files, photos, camera, tools | Anthropic built a custom bar *to keep attention on the input*. Older build was criticised for two mic icons plus a waveform icon (three voice affordances) |
| **Claude Duet** | One ongoing thread, no tab maze | Type or talk | Morning brief; messages you only when something needs you; asks before sending, paying or signing |
| **Gemini** (May 2026 redesign) | Drawer for history, account at the bottom of it | Pill prompt box: `+` on the left, voice and Live on the right. `+` opens a sheet: Photos, Camera, recent images carousel | Centred greeting with the spark above it; Liquid Glass; thin rounded outline icons |
| **Grok** | Chat-first | Photo, document and link analysis live in chat | "Grok Bot" works in the background and "checks in only when it needs your approval" |
| **Hermes Agent** (Nous Research) | Agents and chats | Live voice plus voice notes | Approve straight from the notification; Live Activity shows which agent is working; Face ID lock |
| **Perplexity** | Search-first home | Single input, voice on the right | Research answers with sources; the iPad app was rebuilt to feel native rather than stretched |

## Adopt

1. **The input is the hero.** One rounded composer, placeholder text only, `+` on the left, mic on the right that turns into send when there is text and into stop while Taurus is answering (ChatGPT, Gemini, Claude).
2. **Camera lives in the composer.** Every leader puts camera and photos behind `+`. None gives the camera its own tab.
3. **Three destinations at most.** ChatGPT has three, Claude four, each a real job. Settings lives behind the avatar, not in a tab.
4. **A greeting, the mark, nothing else** when a chat is empty (Gemini, Claude). Two or three suggestion chips at most, just above the composer where the thumb is.
5. **Approval as a first-class card**, never automatic (Duet, Grok Bot, Hermes). Red is used only for the "needs you" card.
6. **Native materials.** Liquid Glass tab bar and floating controls on iOS 26; SF Symbols at one weight.
7. **Errors are small and dismissible.** No app here puts a full-width red strip over content; connection trouble is a small pop-out with a retry.

## Avoid

- Several voice icons (Claude's old composer). One mic: hold to talk.
- A tab for something that is an action (Camera) or something visited once (Settings).
- Paragraphs of explanation on empty states. One line, or none.
- Colour as decoration. Accent for actions, red for "needs you now", nothing else.

## Decision: does Camera need its own tab?

**No.** Taking a picture is how you start a question, not a place you go. It moves into the Ask composer (`+` → Camera / Photos), and the photo lands in the composer as an attachment so you can add words before sending. That is how ChatGPT, Gemini, Claude and Grok all do it.

**New structure: three tabs** (Liquid Glass bar on iOS 26):

| Tab | Symbol | Why |
|---|---|---|
| Today | `sun.horizon` | Approvals, brief, next meeting, inbox, reminders: what Taurus is doing for you |
| Ask | `sparkle` | Chat, voice, camera, photos |
| Health | `heart` | Apple Health and Screen Time numbers that stay on the phone |

Settings opens as a sheet from the avatar button at the top right of every tab. "Can't reach your Mac" is a small glass pop-out under the status bar with Retry and an X; it never covers content and comes back only if the connection drops again.

## Sources

- Claude for iOS design refresh: https://claude.com/changelog/claude-for-ios-design-refresh
- Claude tab bar redesign write-up: https://designcompass.org/en/2026/11/23/claude-mobile-app-tab-bar-redesign/
- Claude mobile critique (older build): https://ixd.prattsi.org/2026/02/design-critique-claude-mobile-app/
- Claude Duet: https://claude.com/blog/claude-duet
- ChatGPT redesign: https://macrumors.com/2026/12/02/chatgpt-redesigned-iphone-duo-expands-dots and https://www.techradar.com/ai-platforms-assistants/chatgpt-just-redesigned-its-mobile-app-here-are-5-tips-to-help-you-get-the-most-out-of-it
- Gemini redesign: https://9to5google.com/2026/05/03/gemini-full-redesign/ and https://gadgets.beebom.com/news/gemini-ios-redesign-brings-a-glowing-background-and-liquid-glass-elements
- Hermes Agent (Nous Research): https://apps.apple.com/app/id6807440627
- Grok: https://apps.apple.com/us/app/grok/id6670324846
- Perplexity iPad: https://9to5mac.com/2025/12/16/perplexitys-revamped-ipad-app-doubles-down-on-research-tools-and-a-more-native-experience/

Caveat: these notes come from write-ups and store listings, not from installing each app. Where a source gave no layout detail (Grok, Perplexity on iPhone), the table says only what was published.
