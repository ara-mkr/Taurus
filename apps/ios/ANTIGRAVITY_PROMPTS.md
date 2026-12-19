# Prompts for Antigravity

Open this folder in Antigravity: `.claude/worktrees/taurus-ios-9d4565` (branch `claude/taurus-ios-9d4565`). Paste one prompt at a time into the agent panel, in order. Wait for each to finish and check it before the next. Every prompt stands on its own.

Rules that go at the top of every prompt are already inside each one.

---

## Prompt 0: Read the project (paste once, first)

```
You are working in the Taurus monorepo, on git branch claude/taurus-ios-9d4565. Taurus is a personal AI assistant: a local Node/TypeScript server on the owner's Mac (apps/server, routes in apps/server/src/index.ts), a React web app (apps/web), an Electron desktop app (apps/desktop), and a native SwiftUI iPhone app in apps/ios (XcodeGen project: apps/ios/project.yml, generated Taurus.xcodeproj is committed).

Read these before doing anything, and tell me in 10 bullet points what the iPhone app does today and how it talks to the Mac:
- apps/ios/README.md
- apps/ios/project.yml
- apps/ios/Taurus/App/AppModel.swift, apps/ios/Taurus/App/TaurusApp.swift
- apps/ios/Taurus/Net/TaurusClient.swift, apps/ios/Taurus/Net/Pairing.swift, apps/ios/Taurus/Net/Models.swift
- apps/ios/Shared/Theme.swift
- apps/broker/README.md and apps/broker/src/worker.ts (the existing Cloudflare sign-in worker)

Hard rules for everything you do in this project:
1. Taurus never sends, posts, buys or calls anything without the owner tapping Approve on a card that shows the whole action. Never add auto-approve anywhere, including notification actions.
2. Secrets never go in the repo. Server secrets live in ~/.taurus on the Mac; Cloudflare secrets go in with `npx wrangler@4 secret put NAME`.
3. Do not edit AGENTS.md, PROJECT_STATE.json or docs/decision-log.md.
4. git: run every git command as `DEVELOPER_DIR=/Library/Developer/CommandLineTools git ...`. Commit on this branch only, never on main. Push with `git push origin claude/taurus-ios-9d4565`.
5. Build check for the iPhone app, run from apps/ios: `xcodegen generate && xcodebuild -project Taurus.xcodeproj -scheme Taurus -destination 'platform=iOS Simulator,name=iPhone 17 Pro' -derivedDataPath build build`. It must end in BUILD SUCCEEDED before you say you're done.
Do not change any code in this step.
```

---

## Prompt 1: The backend (Cloudflare Worker "taurus-cloud")

```
Build Taurus's backend as a new Cloudflare Worker in a new folder apps/cloud. Follow the hard rules from before (approval rule, no secrets in the repo, DEVELOPER_DIR git, this branch only).

What it is: accounts and devices for Taurus, so a person signs in with Google on the phone and on the Mac, and the phone finds that person's Mac without scanning a QR code. Later it will relay traffic when the phone is away from home Wi-Fi.

Stack: Cloudflare Workers + one SQLite-backed Durable Object class `Account` (one object per Google user, `idFromName(googleSub)`). No D1, no KV. TypeScript, no framework, no npm runtime dependencies (use WebCrypto). Copy the style of apps/broker/src/worker.ts.

Files:
- apps/cloud/wrangler.toml: name = "taurus-cloud", main = "src/worker.ts", compatibility_date = "2026-10-01", a durable_objects binding ACCOUNTS -> class Account, a migration tag "v1" with new_sqlite_classes = ["Account"], and [vars] GOOGLE_CLIENT_IDS = "" (comma-separated list of allowed Google OAuth client IDs, filled in later).
- apps/cloud/src/worker.ts: the router and the Account Durable Object.
- apps/cloud/src/google.ts: verify a Google ID token: fetch https://www.googleapis.com/oauth2/v3/certs (cache keys for 1 hour in memory), check the RS256 signature with crypto.subtle, iss is accounts.google.com or https://accounts.google.com, aud is one of GOOGLE_CLIENT_IDS, exp is in the future, email_verified is true.
- apps/cloud/src/session.ts: session tokens = base64url(JSON {sub, email, exp}) + "." + base64url(HMAC-SHA256 with secret SESSION_SECRET). 30 days.
- apps/cloud/test/session.test.ts: tests for session sign/verify and for rejecting a token with a wrong audience, expired, or bad signature (use a locally generated RSA key and a fake JWKS). Run with `node --test`.
- apps/cloud/README.md: what it is, every route, how to deploy, what it stores.

Routes (JSON in and out, CORS off, every error is {error: "plain sentence"}):
- GET /v1/health -> {ok: true}
- POST /v1/auth/google {idToken} -> verifies it, creates or updates the Account (sub, email, name, picture, createdAt, lastSeenAt), returns {token, account: {email, name, picture}}.
- GET /v1/me (Authorization: Bearer <token>) -> {account, devices}
- POST /v1/devices (Bearer) {id, kind: "phone" | "mac", name, lan?: string[], pairingKey?: string, fingerprint?: string} -> upserts that device in the Account, returns {devices}. A Mac sends its Wi-Fi pairing URLs, its pairing key and its certificate fingerprint here so a phone signed in to the same Google account can connect to it directly. Store pairingKey only for kind "mac".
- DELETE /v1/devices/:id (Bearer) -> {devices}
- GET /v1/relay?device=<id> (Bearer, WebSocket upgrade): leave this as a TODO that returns 501 with {error: "Relay is coming soon."}. Don't build it yet.

Never log tokens, keys or ID tokens. Rate limit /v1/auth/google to 30 requests per minute per IP inside the Worker (simple in-memory map is fine).

Then deploy it (wrangler is already logged in to the owner's Cloudflare account):
  cd apps/cloud
  openssl rand -base64 48 | npx wrangler@4 secret put SESSION_SECRET
  npx wrangler@4 deploy
Run the tests, deploy, then curl https://taurus-cloud.<subdomain>.workers.dev/v1/health and show me the output. Put the deployed URL in apps/cloud/README.md. Commit with message "Taurus cloud: accounts and devices on Cloudflare" and push.
```

---

## Prompt 2: Google sign-in client for iOS (the owner does part of this)

Done on 2026-12-19: the iOS client "Taurus iPhone" exists in project oxbot-513223. Just paste the prompt (after Prompt 1 has deployed the backend).

1. Open https://console.cloud.google.com/apis/credentials?project=oxbot-513223 (signed in as akhil.ramudhan@gmail.com).
2. Create credentials -> OAuth client ID -> Application type **iOS**. Name: `Taurus iPhone`. Bundle ID: `com.akhil.taurus`. Create.
3. Copy the **Client ID** (ends in `.apps.googleusercontent.com`) and the **iOS URL scheme** (starts with `com.googleusercontent.apps.`).
4. OAuth consent screen -> Test users: make sure akhil.ramudhan@gmail.com is listed (the app is in Testing).

Then paste this, with the two values filled in:

```
The Google iOS OAuth client for Taurus exists. Client ID: 565678492608-bv6fv14edts5pd0649h834erufbmkm2d.apps.googleusercontent.com. iOS URL scheme: com.googleusercontent.apps.565678492608-bv6fv14edts5pd0649h834erufbmkm2d.
1. In apps/cloud/wrangler.toml set GOOGLE_CLIENT_IDS to that client ID, deploy again with `cd apps/cloud && npx wrangler@4 deploy`.
2. In apps/ios/project.yml, under the Taurus target's info properties, add GIDClientID: <client id>, TaurusCloudURL: <the deployed taurus-cloud URL>, and CFBundleURLTypes with one entry whose CFBundleURLSchemes is [<the iOS URL scheme>]. Run xcodegen generate.
Commit "Taurus iPhone: Google client and cloud URL" and push. Follow the hard rules from before.
```

---

## Prompt 3: Sign in with Google on the iPhone

```
Add "Continue with Google" sign-in to the Taurus iPhone app (apps/ios). Follow the hard rules from before. No third-party packages: use ASWebAuthenticationSession and plain URLSession.

Flow:
1. Google OAuth 2.0 for installed apps with PKCE: authorize URL https://accounts.google.com/o/oauth2/v2/auth with client_id = Info.plist GIDClientID, redirect_uri = "<iOS URL scheme>:/oauth2redirect", response_type=code, scope="openid email profile", code_challenge (S256), state. Run it in ASWebAuthenticationSession with callbackURLScheme = the iOS URL scheme, prefersEphemeralWebBrowserSession = false.
2. Exchange the code at https://oauth2.googleapis.com/token (client_id, code, code_verifier, redirect_uri, grant_type=authorization_code; no client secret for iOS clients) to get the id_token.
3. POST it to <TaurusCloudURL>/v1/auth/google, keep the returned session token in the Keychain (service "taurus.account", accessible after first unlock, this device only), and the account (email, name, picture URL) in AppModel.
4. Register this phone: POST /v1/devices {id: a UUID kept in the Keychain, kind: "phone", name: UIDevice.current.name}.
5. GET /v1/me. If a device with kind "mac" has lan URLs, a pairingKey and a fingerprint, pair with it automatically using the existing pairing code in Taurus/Net/Pairing.swift and AppModel.pair (fetch the certificate authority and check its SHA-256 matches the fingerprint from the cloud; if it doesn't match, stop and show the pairing screen). If no Mac is linked yet, show the existing QR/link pairing as the fallback.

New files: Taurus/Net/Account.swift (CloudClient + Keychain for the session), Taurus/Features/Welcome.swift (the first screen). Change RootView in Taurus/App/TaurusApp.swift so the order is: not signed in -> Welcome; signed in but no Mac -> Pair; paired -> MainView. "Use without an account" on Welcome goes straight to the existing Pair screen (keep that path working).

Welcome screen design (this replaces the old copy-heavy look, see Prompt 4 for the full design language): full-bleed dark background, the Taurus mark (TaurusMark()) large and centred in the upper third, "Taurus" in Typeface.display(44) under it, ONE line under that in secondary text: "Your AI, on your Mac and in your pocket." Then at the bottom: a full-width rounded button with the Google "G" logo drawn as a simple vector (four coloured arcs, not an image download) and "Continue with Google", and under it a plain text button "Use without an account". Nothing else on the screen.

Settings: add an Account section at the top: avatar (AsyncImage of the picture URL, circular), name, email, and "Sign out" (clears the Keychain session, keeps the Mac pairing).

Build until BUILD SUCCEEDED, then run it in the iPhone 17 Pro simulator and screenshot the Welcome screen. Commit "Taurus iPhone: sign in with Google" and push.
```

---

## Prompt 4: Make it a real product (redesign every screen)

```
Redesign the Taurus iPhone app (apps/ios) so it looks and feels like a polished, funded consumer app, not a prototype. The owner's verdict on the current build: "a shit ton of text everywhere slop". Follow the hard rules from before.

Design language (put it in Shared/Theme.swift and use it everywhere):
- Dark only. Background #0B0D10, cards #15181D, raised #1C2027, hairline #FFFFFF at 8% opacity. Text #F2F4F7, secondary #9AA3AF. Accent: the palette's accent (keep the five palettes from Settings; default Slate accent #7FC1EE). Red #FF5A4D only for "needs you now" (rings, approvals waiting, errors).
- Rounded, continuous corners: cards 20, buttons 14 (full-width primary buttons are 54 tall), chips/pills allowed now for small filters, sheets use the system detents. Remove the hard offset shadows entirely; use no shadows or a very soft one (radius 20, 25% black) on floating elements only.
- Type: SF Pro for UI (17 body, 15 secondary, 13 caption), Mona Sans (Typeface.display) only for screen titles (32) and big numbers.
- SF Symbols are welcome now: a real tab bar (TabView with .tabItem Label("Today", systemImage: "sun.max"), Ask "bubble.left.and.text.bubble.right", Camera "camera", Health "heart", Settings "gearshape"), tinted with the accent.
- Spacing on an 8 pt grid, 20 pt side margins.
- Motion: spring animations (response 0.35, damping 0.85) for appearing cards and sheets; haptic .selection on tab and toggle changes, .success when an approval goes through.

Copy rules: at most one short line of helper text per screen, and only when it's needed. Delete every explanatory paragraph in the app (search for long Text("...") strings in Taurus/Features/*.swift and cut them to a few words or remove them). Errors are one sentence. No "Taurus runs on your Mac..." essays.

Screens:
- Today: big greeting (display 32) + date on one line under it. Then cards: "Needs your OK" (approval cards, see below), "Brief" (the summary, then the shared to-dos as rows with round checkboxes that tick with a spring), "Next" (next 3 events: time in a monospaced caption, title, a small "Join" pill when there's a join link), "Inbox" (needs a reply: avatar circle with initials, name, one-line subject). Hide any card that's empty. Pull to refresh.
- Ask: chat bubbles. User messages right-aligned in an accent-tinted bubble, Taurus left-aligned with no bubble, just text. Streaming text appears with a subtle fade. Working steps show as one small grey line with a spinner that updates in place, not a list. Composer pinned at the bottom: a rounded text field with a "+" button on the left (attach photo) and on the right a mic button that you hold to talk (it grows and pulses with the audio level while listening) which turns into an arrow send button when there's text. The empty state is just the Taurus mark and three suggestion chips ("What's on today?", "Draft a reply to my last email", "Remind me at 5 to call mom") that send when tapped.
- Approval card: the app icon of the action's app if known else a symbol, the title in semibold, "To …" in secondary, the message text in a quoted inset, any lines as two-column rows, then two buttons side by side: "Decline" (grey) and "Approve" (accent, filled). After tapping: the card collapses to one line "Sent", "Declined" etc. with a check animation. Approve must still only fire from that tap.
- Ring (Taurus is calling): keep the full-screen red, but make it look like a real incoming call: the Taurus mark in a pulsing circle at the top, reason in small caps, title large, detail under it, and at the bottom two big round buttons like the iPhone call screen: green "I'm on it" (checkmark) and grey "Snooze" (moon.zzz), plus "Open" as a text button if there's a link.
- Camera: full-bleed live preview edge to edge, a big round shutter button at the bottom centre, a small rounded thumbnail button bottom-left for choosing from Photos. After taking a photo: the photo fills the screen and a floating rounded text field asks "Ask about this…" with a send arrow.
- Health: a hero ring or big number for last night's sleep (hours and minutes in display type, stage bar under it: deep/core/REM as a segmented horizontal bar), then a 2x2 grid of rounded tiles (Resting HR, HRV, Steps, Active kcal) each with a small sparkline of the last 7 days (query 7 days from HealthKit), then workouts as rows with SF Symbols per type. Screen Time below as its own card. "Ask Taurus about today" as a secondary button at the bottom. Connect state: one card with a heart symbol, one line, and a "Connect Apple Health" button.
- Settings: a standard inset grouped List styled dark: Account, Your Mac (address, Connected/Can't reach status as a coloured dot + word), Notifications, Colours (horizontal row of round swatches), Morning brief, Voice, Unpair/Sign out at the bottom in red.
- Pair: the mark, "Connect to your Mac" (display 32), a big "Scan code" button and a "Paste link" text field. Nothing else. Fix: the link field placeholder must be secondary grey, and pressing Return on the field starts pairing.

Keep all existing behaviour and server routes working (pairing, pinned HTTPS, streaming ask, approvals, ring, notifications, health, Screen Time). Build until BUILD SUCCEEDED. Run it in the iPhone 17 Pro simulator and screenshot every tab. Then look at each screenshot critically: anything that looks generic, cramped, misaligned, or has more than one line of helper text gets fixed, and screenshot again. Repeat until it looks like something Apple would feature. Commit "Taurus iPhone: product redesign" and push.
```

---

## Prompt 5: Fix the live stream over pinned HTTPS

```
Bug in the Taurus iPhone app (apps/ios): after pairing over HTTPS with the Mac's own certificate, normal requests work (the dashboard loads) but the live event stream fails with "The certificate for this server is invalid". The stream is TaurusClient.events() in apps/ios/Taurus/Net/TaurusClient.swift, which uses longSession.bytes(for:). The trust check is PinnedTrust in apps/ios/Taurus/Net/Pairing.swift, set as the session delegate.

Likely cause: for async bytes(for:) tasks, URLSession delivers the server-trust challenge through the task-level delegate method urlSession(_:task:didReceive:completionHandler:), which PinnedTrust doesn't implement, so the system's default trust check runs and rejects the Mac's private certificate. Fix: make PinnedTrust also conform to URLSessionTaskDelegate and implement the task-level challenge method with the same pinned check (share one function). Also pass `delegate: trust` to the bytes(for:delegate:) and data(for:delegate:) calls to be safe.

Test it for real: start a throwaway Taurus server from this branch (it won't touch the owner's data):
  cd apps/server && TAURUS_HOME=/tmp/taurus-test TAURUS_PORT=8797 TAURUS_HOST=0.0.0.0 node src/index.ts
get the pairing link with `curl -s http://127.0.0.1:8797/api/phone`, pair the simulator app with it, and confirm the red "Can't reach your Mac" strip doesn't appear and that "Ring me now" in Settings brings up the ring screen within a second. Screenshot the ring screen. Stop the test server after. Commit "Taurus iPhone: pinned HTTPS for the live stream" and push. Follow the hard rules from before.
```

---

## Prompt 6: The Mac signs in too (do this after Prompts 1-3)

```
Make the Taurus Mac server register itself with the Taurus cloud so a phone signed in to the same Google account finds it automatically. Follow the hard rules from before. Another session may be editing apps/server at the same time: keep your change small and in a new file, and touch index.ts only to call it.

- New file apps/server/src/cloud.ts: if the owner has signed in (a session token saved with store.saveSecret('TAURUS_CLOUD_TOKEN', ...)), then on start and whenever the Wi-Fi address changes, POST <TAURUS_CLOUD_URL>/v1/devices with {id: a stable id saved in the store, kind: "mac", name: os.hostname(), lan: the same pairing URLs /api/phone returns (without the key), pairingKey: store.pairingKey(), fingerprint: the TLS fingerprint}. Only while "Let my phone connect" is on (TAURUS_HOST is not 127.0.0.1).
- Sign-in on the Mac: a route GET /api/cloud/signin that opens Google sign-in through the existing broker flow is the best UX but needs a web client; for now add POST /api/cloud/token {token} that only accepts requests from this Mac (isLoopback) and stores it, and a Settings -> Phone line in apps/web that says "Signed in as …" or shows a "Sign in with Google" button. Coordinate the web sign-in with the existing apps/broker Google flow if you can do it cleanly; otherwise leave a clear TODO.
Run the server tests (cd apps/server && node --test test/), commit "Taurus Mac: register with Taurus cloud" and push.
```

---

## Prompt 7: Final check (any time)

```
Review everything on branch claude/taurus-ios-9d4565 against main and claude/taurus-polish-lens: build the iPhone app, run apps/cloud tests and apps/server tests, launch the app in the iPhone 17 Pro simulator and screenshot every screen. List anything broken, ugly or unfinished, fix what you can, and update apps/ios/README.md so it describes what the app does now (keep it short). Commit and push. Follow the hard rules from before.
```
