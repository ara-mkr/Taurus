// Taurus cloud: accounts and devices on Cloudflare Workers + SQLite-backed Durable Objects.
// One Account Durable Object per Google user (idFromName(googleSub)). No D1, no KV, no runtime dependencies.
import { verifyGoogleIdToken } from './google.ts';
import { signSession, verifySession } from './session.ts';

interface SqlCursor<T = Record<string, unknown>> {
  toArray(): T[];
}

interface SqlStorage {
  exec<T = Record<string, unknown>>(query: string, ...bindings: unknown[]): SqlCursor<T>;
}

interface DurableObjectStorage {
  sql: SqlStorage;
}

interface DurableObjectState {
  storage: DurableObjectStorage;
  blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>;
}

interface DurableObjectStub {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

interface DurableObjectNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): DurableObjectStub;
}

export interface Env {
  ACCOUNTS: DurableObjectNamespace;
  SESSION_SECRET?: string;
  GOOGLE_CLIENT_IDS?: string;
}

export interface DeviceRecord {
  id: string;
  kind: 'phone' | 'mac';
  name: string;
  lan?: string[];
  pairingKey?: string;
  fingerprint?: string;
  updatedAt: string;
}

const headers = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });

const fail = (status: number, error: string) => json(status, { error });

// In-memory per-isolate rate limiter for /v1/auth/google: 30 requests per minute per IP.
const AUTH_LIMIT = 30;
const AUTH_WINDOW_MS = 60_000;
const authHits = new Map<string, { count: number; resetAt: number }>();

function checkAuthRateLimit(request: Request, now = Date.now()): boolean {
  const ip =
    request.headers.get('CF-Connecting-IP') ??
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ??
    'unknown';
  if (authHits.size > 500) {
    for (const [k, v] of authHits) {
      if (v.resetAt <= now) authHits.delete(k);
    }
  }
  const entry = authHits.get(ip);
  if (!entry || entry.resetAt <= now) {
    authHits.set(ip, { count: 1, resetAt: now + AUTH_WINDOW_MS });
    return true;
  }
  if (entry.count >= AUTH_LIMIT) return false;
  entry.count++;
  return true;
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json();
    return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function requireSession(request: Request, env: Env) {
  if (!env.SESSION_SECRET) return null;
  const auth = request.headers.get('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  if (!token) return null;
  return verifySession(env.SESSION_SECRET, token);
}

export class Account {
  private sql: SqlStorage;

  constructor(state: DurableObjectState, _env: Env) {
    this.sql = state.storage.sql;
    state.blockConcurrencyWhile(async () => {
      this.sql.exec(`
        CREATE TABLE IF NOT EXISTS account (
          sub TEXT PRIMARY KEY,
          email TEXT NOT NULL,
          name TEXT,
          picture TEXT,
          created_at TEXT NOT NULL,
          last_seen_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS devices (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          name TEXT NOT NULL,
          lan TEXT,
          pairing_key TEXT,
          fingerprint TEXT,
          updated_at TEXT NOT NULL
        );
      `);
    });
  }

  private listDevices(): DeviceRecord[] {
    const rows = this.sql
      .exec<{
        id: string;
        kind: string;
        name: string;
        lan: string | null;
        pairing_key: string | null;
        fingerprint: string | null;
        updated_at: string;
      }>('SELECT id, kind, name, lan, pairing_key, fingerprint, updated_at FROM devices ORDER BY updated_at DESC')
      .toArray();

    return rows.map(row => {
      let lan: string[] | undefined;
      if (row.lan) {
        try {
          const parsed = JSON.parse(row.lan);
          if (Array.isArray(parsed)) lan = parsed;
        } catch {
          // ignore malformed stored lan
        }
      }
      const kind = row.kind === 'mac' ? 'mac' : 'phone';
      return {
        id: row.id,
        kind,
        name: row.name,
        ...(lan ? { lan } : {}),
        ...(kind === 'mac' && row.pairing_key ? { pairingKey: row.pairing_key } : {}),
        ...(row.fingerprint ? { fingerprint: row.fingerprint } : {}),
        updatedAt: row.updated_at,
      };
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'POST' && url.pathname === '/account') {
      const body = await readJson(request);
      if (!body || typeof body.sub !== 'string' || typeof body.email !== 'string') {
        return fail(400, 'Invalid account payload.');
      }
      const now = new Date().toISOString();
      const name = typeof body.name === 'string' ? body.name : null;
      const picture = typeof body.picture === 'string' ? body.picture : null;

      this.sql.exec(
        `INSERT INTO account (sub, email, name, picture, created_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(sub) DO UPDATE SET
           email = excluded.email,
           name = excluded.name,
           picture = excluded.picture,
           last_seen_at = excluded.last_seen_at`,
        body.sub,
        body.email,
        name,
        picture,
        now,
        now,
      );
      return json(200, { ok: true });
    }

    if (request.method === 'GET' && url.pathname === '/me') {
      const row = this.sql
        .exec<{
          sub: string;
          email: string;
          name: string | null;
          picture: string | null;
          created_at: string;
          last_seen_at: string;
        }>('SELECT sub, email, name, picture, created_at, last_seen_at FROM account LIMIT 1')
        .toArray()[0];

      if (!row) return fail(404, 'Account not found.');

      return json(200, {
        account: {
          email: row.email,
          ...(row.name ? { name: row.name } : {}),
          ...(row.picture ? { picture: row.picture } : {}),
          createdAt: row.created_at,
          lastSeenAt: row.last_seen_at,
        },
        devices: this.listDevices(),
      });
    }

    if (request.method === 'POST' && url.pathname === '/devices') {
      const body = await readJson(request);
      if (!body) return fail(400, 'Invalid JSON body.');

      const id = typeof body.id === 'string' ? body.id.trim() : '';
      const kind = body.kind;
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!id || (kind !== 'phone' && kind !== 'mac') || !name) {
        return fail(400, 'Device id, kind ("phone" or "mac"), and name are required.');
      }

      let lanJson: string | null = null;
      if (body.lan !== undefined) {
        if (!Array.isArray(body.lan) || !body.lan.every(item => typeof item === 'string')) {
          return fail(400, 'Device lan must be an array of strings.');
        }
        lanJson = JSON.stringify(body.lan);
      }

      // Store pairingKey only for kind "mac".
      const pairingKey = kind === 'mac' && typeof body.pairingKey === 'string' && body.pairingKey
        ? body.pairingKey
        : null;
      const fingerprint = typeof body.fingerprint === 'string' && body.fingerprint ? body.fingerprint : null;
      const now = new Date().toISOString();

      this.sql.exec(
        `INSERT INTO devices (id, kind, name, lan, pairing_key, fingerprint, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           kind = excluded.kind,
           name = excluded.name,
           lan = excluded.lan,
           pairing_key = excluded.pairing_key,
           fingerprint = excluded.fingerprint,
           updated_at = excluded.updated_at`,
        id,
        kind,
        name,
        lanJson,
        pairingKey,
        fingerprint,
        now,
      );

      return json(200, { devices: this.listDevices() });
    }

    if (request.method === 'DELETE' && url.pathname.startsWith('/devices/')) {
      const id = decodeURIComponent(url.pathname.slice('/devices/'.length));
      if (!id) return fail(400, 'Device id is required.');
      this.sql.exec('DELETE FROM devices WHERE id = ?', id);
      return json(200, { devices: this.listDevices() });
    }

    return fail(404, 'Not found.');
  }
}

export async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);

  if (request.method === 'GET' && url.pathname === '/v1/health') {
    return json(200, { ok: true });
  }

  if (request.method === 'POST' && url.pathname === '/v1/auth/google') {
    if (!checkAuthRateLimit(request)) {
      return fail(429, 'Too many sign-in attempts. Try again in a minute.');
    }
    if (!env.SESSION_SECRET) {
      return fail(500, 'Session signing is not configured.');
    }
    const body = await readJson(request);
    const idToken = typeof body?.idToken === 'string' ? body.idToken.trim() : '';
    if (!idToken) {
      return fail(400, 'Google ID token is required.');
    }

    let user;
    try {
      user = await verifyGoogleIdToken(idToken, env.GOOGLE_CLIENT_IDS);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Invalid Google ID token.';
      const status = message === 'Google sign-in is not configured.' ? 500 : 401;
      return fail(status, message);
    }

    const stub = env.ACCOUNTS.get(env.ACCOUNTS.idFromName(user.sub));
    const upsert = await stub.fetch('https://account.internal/account', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sub: user.sub,
        email: user.email,
        name: user.name ?? null,
        picture: user.picture ?? null,
      }),
    });
    if (!upsert.ok) {
      return fail(500, 'Could not save account.');
    }

    const token = await signSession(env.SESSION_SECRET, { sub: user.sub, email: user.email });
    return json(200, {
      token,
      account: {
        email: user.email,
        ...(user.name ? { name: user.name } : {}),
        ...(user.picture ? { picture: user.picture } : {}),
      },
    });
  }

  if (request.method === 'GET' && url.pathname === '/v1/me') {
    const session = await requireSession(request, env);
    if (!session) return fail(401, 'Sign in again to continue.');
    const stub = env.ACCOUNTS.get(env.ACCOUNTS.idFromName(session.sub));
    return stub.fetch('https://account.internal/me', { method: 'GET' });
  }

  if (request.method === 'POST' && url.pathname === '/v1/devices') {
    const session = await requireSession(request, env);
    if (!session) return fail(401, 'Sign in again to continue.');
    const body = await readJson(request);
    if (!body) return fail(400, 'Invalid JSON body.');
    const stub = env.ACCOUNTS.get(env.ACCOUNTS.idFromName(session.sub));
    return stub.fetch('https://account.internal/devices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  if (request.method === 'DELETE' && url.pathname.startsWith('/v1/devices/')) {
    const session = await requireSession(request, env);
    if (!session) return fail(401, 'Sign in again to continue.');
    const rawId = url.pathname.slice('/v1/devices/'.length);
    if (!rawId || rawId.includes('/')) return fail(400, 'Invalid device id.');
    const stub = env.ACCOUNTS.get(env.ACCOUNTS.idFromName(session.sub));
    return stub.fetch(`https://account.internal/devices/${rawId}`, { method: 'DELETE' });
  }

  if (request.method === 'GET' && url.pathname === '/v1/relay') {
    const session = await requireSession(request, env);
    if (!session) return fail(401, 'Sign in again to continue.');
    // TODO: WebSocket relay for reaching the Mac away from home Wi-Fi.
    return fail(501, 'Relay is coming soon.');
  }

  return fail(404, 'Not found.');
}

export default { fetch: handle };
