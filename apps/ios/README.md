# Taurus for iPhone

A native SwiftUI app for Taurus. It talks to Taurus on your Mac over your Wi-Fi, using the same routes and pairing key as the phone web app. Nothing goes through a cloud service.

What it does:

| Tab | What you get |
|---|---|
| Today | Approvals waiting for your OK (Approve / Decline), the brief, what needs a reply, what's next, reminders. Pull to refresh. |
| Ask | Chat with Taurus. Type, or hold to talk (Apple speech recognition, on the iPhone). Answers stream in as Taurus writes them. Approval cards come back inline. Spoken questions get spoken answers, in Taurus's own Kokoro voice from the Mac when it's loaded, otherwise the iPhone's voice. Attach a photo. |
| Camera | Take a photo (or choose one) and ask Taurus about it. The answer opens in Ask. |
| Health | Apple Health, read only: heart rate, resting heart rate, HRV, last night's sleep (deep, REM, core), steps, active energy, this week's workouts. Below it, Apple's own Screen Time report. |
| Settings | Your Mac's address and certificate fingerprint, the five Taurus colour palettes, "Ring me now", call-screen and morning-brief options, spoken answers, unpair. |

When Taurus rings you (`apps/server/src/ring.ts`), the app goes full-screen Taurus red with the two-tone alarm and heavy haptics. "I'm on it" stops the ring on every device, "Snooze 5 min" rings again in five minutes, and "Open" goes to the meeting or email. In the background you get a time-sensitive notification, with "I'm on it" and "Snooze" right on it. When iOS lets the app run, you also get the iPhone's own incoming-call screen (CallKit), with "Taurus" as the caller.

The approval rule holds: **the app never approves anything by itself.** Approve and Decline run only when you tap them on a card that shows the whole action. Approval notifications only open the app; they carry no Approve button. The server binds each approval to the exact card through its digest.

## Build and run

Needs Xcode 15 or newer (built with Xcode 27) and iOS 17 or newer.

```bash
cd apps/ios
xcodegen generate        # only if you changed project.yml; Taurus.xcodeproj is committed
open Taurus.xcodeproj
```

Command line, for the Simulator:

```bash
xcodebuild -project apps/ios/Taurus.xcodeproj -scheme Taurus -destination 'platform=iOS Simulator,name=iPhone 17' -derivedDataPath apps/ios/build build
```

On your own iPhone:

1. Xcode → Settings → Accounts: sign in with your Apple ID.
2. Select the Taurus target → Signing & Capabilities → Team: your team. Do the same for TaurusScreenTime. If the bundle id `com.akhil.taurus` is taken, change `TAURUS_BUNDLE_ID` in `project.yml` and run `xcodegen generate`.
3. Plug in the iPhone. Turn on Developer Mode (Settings → Privacy & Security). Press Run.

## Pairing

1. On the Mac, open Taurus → Settings → Phone and turn on **Let my phone connect**. Or start the server with `TAURUS_HOST=0.0.0.0`.
2. On the iPhone, open Taurus and tap **Scan the code**, or paste the pairing link (`https://<Mac's Wi-Fi address>:8788/?key=…`).
3. With HTTPS on, the app downloads your Mac's certificate authority from `http://<address>:8787/taurus-ca.cer` and shows its SHA-256 fingerprint. Compare it with the fingerprint on the Mac's Phone page, then tap **It matches**. From then on the app trusts only that certificate, and only for that address. You don't install a profile.
4. The key goes in the iPhone's Keychain. Every request sends it in the `x-taurus-key` header, which the server already accepts (`apps/server/src/index.ts`).

The app talks to your Mac over plain http or Taurus's own HTTPS. `NSAllowsLocalNetworking` in `Info.plist` covers `.local` names. App Transport Security doesn't apply to IP addresses at all. There is no exception for any internet host. iOS asks once for Local Network access; say yes.

Away from home, see "Reaching the Mac away from home" in the project docs (Tailscale). Pair with the Tailscale address the same way.

## Permissions and entitlements

| What | Where | Needs |
|---|---|---|
| Camera | Camera tab, QR pairing | `NSCameraUsageDescription`. Nothing else. |
| Microphone + Speech | Hold to talk | `NSMicrophoneUsageDescription`, `NSSpeechRecognitionUsageDescription`. Recognition runs on the iPhone when it supports that (`requiresOnDeviceRecognition`). |
| Notifications | Rings, approvals, reminders, morning brief | Asked after pairing. All are local notifications, so no push entitlement is needed. Rings and approvals are **time-sensitive** (`com.apple.developer.usernotifications.time-sensitive`), so they break through Focus once you allow that for Taurus. |
| HealthKit | Health tab | `com.apple.developer.healthkit`, `NSHealthShareUsageDescription`. Read only: the app asks for no write access. A free Apple ID can sign HealthKit apps. |
| Family Controls | Screen Time | `com.apple.developer.family-controls` on the app **and** the TaurusScreenTime extension. See below. |
| Background App Refresh | Rings and approvals while closed | `UIBackgroundModes: fetch`, `BGTaskSchedulerPermittedIdentifiers`. iOS decides when it runs. |
| CallKit | iPhone call screen for rings | No entitlement. |

### Screen Time

Apple doesn't let any app read Screen Time numbers. What it allows is showing **Apple's own report** inside the app through a DeviceActivity report extension (`ScreenTimeReport/`). iOS runs that extension in a sandbox with no network and no shared storage, so you see the numbers and Taurus never does.

- This needs the **Family Controls entitlement**. For development on your own iPhone, the "Family Controls (Development)" capability works with a paid Apple Developer account. To ship to TestFlight or the App Store, Apple has to approve the distribution entitlement first, through the [Family Controls request form](https://developer.apple.com/contact/request/family-controls-distribution).
- A free Apple ID can't sign Family Controls. If signing fails, turn Screen Time off: in `project.yml`, remove `SCREEN_TIME` from `SWIFT_ACTIVE_COMPILATION_CONDITIONS`, remove the `TaurusScreenTime` dependency and target, and delete the `com.apple.developer.family-controls` line from the app's entitlements. Then run `xcodegen generate`. The Health tab then says Screen Time is left out of this build.
- The Simulator has no Screen Time data, so the report there is empty.

## Taurus calls you: what works locally, and what doesn't

What works with no cloud pieces:

- **App open:** the live event stream (`GET /api/ring/stream`, the same one every Taurus screen keeps) delivers a ring within a second. You get the full-screen ring, alarm and haptics.
- **Just left the app:** iOS keeps the stream open for about 30 seconds. A ring in that window becomes a time-sensitive notification plus the iPhone call screen (CallKit).
- **App in the background, or closed:** Background App Refresh checks `GET /api/ring/active` and `GET /api/approvals` when iOS allows, which is every 15 minutes at best and often less. That makes it a backstop, not real-time.
- **Phone locked, app closed:** the Mac's existing ladder covers this. An **ntfy** push goes out at once (install the ntfy app and subscribe to your topic), and if nobody answers, the **Twilio** call follows after `escalateAfterSeconds`. Save the Twilio number as a Favorite contact so it rings through Focus.
- **Reminders** from the Mac become local notifications on the phone at their time, so they fire even offline. The **morning brief** is a local notification at the brief time set on your Mac (8:00 unless changed), holding the newest brief the phone has. The Mac also pushes it through ntfy if that's set up. If that brief is older than the morning it lands on, the notification says only that a brief is waiting.

What real "Taurus is calling" (a VoIP call while the app is closed) would need:

1. A **paid Apple Developer Program** membership ($99/yr). Free personal teams can't use push.
2. The **Push Notifications** capability plus the `voip` background mode, and **PushKit** in the app: register for a VoIP token, send it to the Mac, and call `reportNewIncomingCall` immediately on every VoIP push, or iOS stops delivering them.
3. An **APNs sender on the Mac**: HTTP/2 to `api.push.apple.com`, a token-based `.p8` key, topic `<bundle id>.voip`. The Mac can send this itself; no relay server is needed.
4. New server routes for it, listed below.

Free accounts also limit how long the app lasts: a free Apple ID's build stops opening after **7 days**, so you re-run it from Xcode. A paid account lasts a year.

AlarmKit (iOS 26) could ring scheduled meetings through Silent and Focus even with the Mac off. That's milestone M2 in the phone-app plan and isn't built here.

## Requests for the server (not built; `apps/server` wasn't changed)

- Already used, no request needed: `GET /api/morning` (the morning brief and the Mac's brief time) and `GET` / `PATCH /api/todos` (the shared to-do list, ticked off from Today). On an older Mac without them, Today falls back to the dashboard's brief line.
- `POST /api/devices` `{ name, platform: "ios", voipToken? }`: register the phone, for VoIP push later.
- APNs VoIP sender, used by `ring()` alongside ntfy.
- `POST /api/body` (or similar) for a short daily health summary, if you want Taurus to know your sleep and recovery without asking. Until then, health numbers stay on the phone. "Ask Taurus about today" sends them only when you tap it, and says so (`Taurus/Features/Health.swift`, `TODO(health-sync)`).
- Optional: an `escalateAt` time on `Ring`, so the ring screen can show "Calling you in 40 s" as in the design.

## Layout

```
apps/ios/
  project.yml                 XcodeGen spec (source of truth for the project, Info.plists and entitlements)
  Taurus.xcodeproj            generated, committed
  Shared/                     used by the app and the Screen Time extension
    Theme.swift               palettes (the Mac's five, dark), Mona Sans, square panels and buttons
    Mark.swift                the horns-and-eyes mark, from design/logo/taurus-mascot.svg
    Fonts/                    Mona Sans variable font (converted from apps/web/public/fonts, SIL OFL 1.1)
  Taurus/
    App/                      app entry, model, tab bar
    Net/                      pairing (Keychain, certificate pinning), the API client, JSON models
    Services/                 notifications, background refresh, ring alarm, CallKit, speech in and out
    Features/                 Today, Ask (+ approval card), Ring, Camera, Health, Screen Time, Settings, Pair
  ScreenTimeReport/           DeviceActivity report extension
```

Design: dark only, matching the Mac's Deck. Hard square edges, a 1 pt border, a hard 3 pt shadow. SF Pro for everything you read and press. Mona Sans, wide and heavy, only for page titles, the greeting and big numbers. Words instead of icons, with no badges and no purple. Red means only "needs you now": rings, approvals waiting, errors.

The Mona Sans file is GitHub's variable font, converted from WOFF2 to TTF with its glyphs untouched. Its license (`Shared/Fonts/MonaSans-OFL-1.1.txt`) ships with the app.
