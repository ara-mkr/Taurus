# Taurus Cloud

Accounts and device discovery for Taurus on Cloudflare Workers, backed by one SQLite-backed Durable Object (`Account`) per Google user (`idFromName(googleSub)`).

When you sign in with Google on your Mac and on your iPhone, your Mac registers its local Wi-Fi pairing URLs, pairing key, and certificate fingerprint here so the phone can find and connect to your Mac without scanning a QR code.

Live: https://taurus-cloud.taurus-signin.workers.dev

## Routes

All routes use JSON (`{error: "..."}` on failure) with CORS disabled.

- `GET /v1/health` -> `{ ok: true }`
- `POST /v1/auth/google` `{ idToken }` -> Verifies the Google ID token (RS256 against `https://www.googleapis.com/oauth2/v3/certs`, `iss`, `aud` in `GOOGLE_CLIENT_IDS`, `exp`, `email_verified`), upserts the `Account` Durable Object, and returns `{ token, account: { email, name, picture } }`. Rate-limited to 30 requests/minute per IP.
- `GET /v1/me` (`Authorization: Bearer <token>`) -> `{ account, devices }`
- `POST /v1/devices` (`Authorization: Bearer <token>`) `{ id, kind: "phone" | "mac", name, lan?: string[], pairingKey?: string, fingerprint?: string }` -> Upserts the device in the account and returns `{ devices }`. `pairingKey` is stored only for `kind: "mac"`.
- `DELETE /v1/devices/:id` (`Authorization: Bearer <token>`) -> Removes the device and returns `{ devices }`.
- `GET /v1/relay?device=<id>` (`Authorization: Bearer <token>`) -> Returns `501` `{ error: "Relay is coming soon." }` (placeholder for future away-from-home WebSocket relay).

## What it stores

Inside each user's `Account` SQLite Durable Object:

- `account`: `sub`, `email`, `name`, `picture`, `created_at`, `last_seen_at`
- `devices`: `id`, `kind`, `name`, `lan`, `pairing_key` (only for `mac`), `fingerprint`, `updated_at`

## Test

```sh
cd apps/cloud
node --test
```

## Deploy

```sh
cd apps/cloud
openssl rand -base64 48 | npx wrangler@4 secret put SESSION_SECRET
npx wrangler@4 deploy
```

Set `GOOGLE_CLIENT_IDS` in `wrangler.toml` (comma-separated Google OAuth client IDs) before enabling Google sign-in.
