# Taurus for iPhone

A native SwiftUI app for Taurus (iOS 17+). Sign in with Google to find your Mac automatically via Taurus Cloud (`apps/cloud`), or pair directly over Wi-Fi with a QR code or pairing link. Over HTTPS, the app pins exclusively to your Mac's own CA certificate.

## Tabs

Three tabs (why: [DESIGN_RESEARCH.md](DESIGN_RESEARCH.md)). Settings opens from the avatar at the top right. When the Mac can't be reached, a small "Mac offline" pop-out with Retry and an X appears at the top of the screen.

- **Today:** Approvals waiting for your OK (`Approve` / `Decline`), morning brief and shared to-dos, next 3 calendar events, inbox items needing a reply, and reminders. Pull to refresh.
- **Ask:** Streaming chat with Taurus (`POST /api/ask`), inline approval cards, hold-to-talk on-device speech recognition, and spoken answers (Mac Kokoro voice or iPhone voice). The composer's `+` opens Camera or Photos; the picture lands in the composer so you can add words before sending.
- **Health:** Read-only Apple HealthKit summary (sleep stages, 7-day Resting HR, HRV, Steps, and Active kcal sparklines, workouts) and Apple's sandboxed Screen Time report (`TaurusScreenTime`).
- **Settings** (sheet, from the avatar): Google account, Mac connection status and fingerprint, notifications, five dark colour palettes, morning brief schedule, voice answers, and unpair/sign out.

When Taurus rings you, the app presents a full-screen red incoming-call view (`I'm on it`, `Snooze`, `Open`) alongside CallKit and time-sensitive local notifications. Approvals never auto-approve—actions run only when you tap **Approve** on the card.

## Build & Run

Needs Xcode 15+ and iOS 17+. `Taurus.xcodeproj` is generated from `project.yml` via `xcodegen generate`.

```bash
cd apps/ios
xcodegen generate
xcodebuild -project Taurus.xcodeproj -scheme Taurus -destination 'platform=iOS Simulator,OS=26.5,name=iPhone 17 Pro' -derivedDataPath build build
```

Screenshot mode (Debug builds only, no network, ring alarm muted): launch with `-demo`, plus any of `-demoTab today|ask|health`, `-demoChat`, `-demoOffline`, `-demoRing`, `-demoSettings`, `-demoEmpty`, `-demoWelcome`, `-demoPair`:

```bash
xcrun simctl launch booted com.akhil.taurus -demo -demoTab ask -demoChat
```

For Screen Time on a physical iPhone, select your Development Team on both `Taurus` and `TaurusScreenTime` (requires the Family Controls capability; remove `SCREEN_TIME` and `TaurusScreenTime` in `project.yml` if signing with a free Apple ID).
