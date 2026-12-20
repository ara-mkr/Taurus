// Registers this Mac with Taurus Cloud so an iPhone signed in to the same Google account finds it automatically.
// Never logs session tokens or pairing keys.
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { hostname } from 'node:os';
import { HttpError, store } from './store.ts';

export interface CloudLanInfo {
  host: string;
  lan: string[];
  fingerprint?: string;
}

interface CloudDoc {
  id?: string;
  email?: string;
  name?: string;
}

const cloudUrl = () => (process.env.TAURUS_CLOUD_URL || 'https://taurus-cloud.taurus-signin.workers.dev').replace(/\/$/, '');

let currentInfo: (() => CloudLanInfo) | null = null;
let lastLanKey = '';
let poller: ReturnType<typeof setInterval> | null = null;

export function cloudDeviceId(): string {
  const doc = store.doc<CloudDoc>('cloud.json', {});
  if (doc.id) return doc.id;
  const id = randomUUID();
  store.saveDoc('cloud.json', { ...doc, id });
  return id;
}

export function cloudStatus() {
  const token = store.secret('TAURUS_CLOUD_TOKEN');
  const doc = store.doc<CloudDoc>('cloud.json', {});
  return {
    signedIn: Boolean(token),
    ...(token && doc.email ? { email: doc.email } : {}),
    ...(token && doc.name ? { name: doc.name } : {}),
    cloudUrl: cloudUrl(),
  };
}

export async function registerWithCloud(getInfo: () => CloudLanInfo): Promise<void> {
  const token = store.secret('TAURUS_CLOUD_TOKEN');
  if (!token) return;
  const info = getInfo();
  // Only register while "Let my phone connect" is on.
  if (info.host === '127.0.0.1' || info.lan.length === 0) return;

  const payload = {
    id: cloudDeviceId(),
    kind: 'mac' as const,
    name: hostname(),
    lan: info.lan,
    pairingKey: store.pairingKey(),
    ...(info.fingerprint ? { fingerprint: info.fingerprint } : {}),
  };

  try {
    const res = await fetch(`${cloudUrl()}/v1/devices`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) {
      lastLanKey = info.lan.join(',');
    } else if (res.status === 401) {
      console.warn('Taurus cloud session expired; sign in again on Settings -> Phone.');
    }
  } catch {
    // Best-effort registration; retry on next network check.
  }
}

export function startCloudRegistration(getInfo: () => CloudLanInfo): void {
  currentInfo = getInfo;
  void registerWithCloud(getInfo);

  if (poller) return;
  poller = setInterval(() => {
    if (!currentInfo) return;
    const info = currentInfo();
    const lanKey = info.lan.join(',');
    if (lanKey && lanKey !== lastLanKey) {
      void registerWithCloud(currentInfo);
    }
  }, 30_000);
  poller.unref();
}

export async function saveCloudToken(token: string): Promise<ReturnType<typeof cloudStatus>> {
  const clean = token.trim();
  if (!clean) throw new HttpError(400, 'Token is required.');

  const res = await fetch(`${cloudUrl()}/v1/me`, {
    headers: { Authorization: `Bearer ${clean}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 401) throw new HttpError(401, 'That cloud token was rejected.');
  if (!res.ok) throw new HttpError(502, 'Could not verify the cloud token.');

  const data = (await res.json()) as { account?: { email?: string; name?: string } };
  store.setSecrets({ TAURUS_CLOUD_TOKEN: clean });
  const doc = store.doc<CloudDoc>('cloud.json', {});
  store.saveDoc('cloud.json', {
    ...doc,
    id: doc.id ?? randomUUID(),
    email: data.account?.email,
    name: data.account?.name,
  });

  if (currentInfo) void registerWithCloud(currentInfo);
  return cloudStatus();
}

export function clearCloudToken(): ReturnType<typeof cloudStatus> {
  store.setSecrets({ TAURUS_CLOUD_TOKEN: '' });
  const doc = store.doc<CloudDoc>('cloud.json', {});
  store.saveDoc('cloud.json', { id: doc.id });
  lastLanKey = '';
  return cloudStatus();
}

export async function cloudRoute(
  req: IncomingMessage,
  res: ServerResponse,
  loopback: boolean,
  readJson: () => Promise<{ token?: string }>,
  send: (res: ServerResponse, status: number, body: unknown) => void,
): Promise<void> {
  const method = req.method ?? 'GET';
  const path = (req.url ?? '/').split('?')[0];

  if (method === 'GET' && path === '/api/cloud/status') {
    return send(res, 200, cloudStatus());
  }

  if (method === 'POST' && path === '/api/cloud/token') {
    if (!loopback) return send(res, 403, { error: 'Only Taurus on this Mac can save a cloud token.' });
    const body = await readJson();
    return send(res, 200, await saveCloudToken(body.token ?? ''));
  }

  if (method === 'DELETE' && path === '/api/cloud/token') {
    if (!loopback) return send(res, 403, { error: 'Only Taurus on this Mac can sign out of Taurus Cloud.' });
    return send(res, 200, clearCloudToken());
  }

  if (method === 'GET' && path === '/api/cloud/signin') {
    if (!loopback) return send(res, 403, { error: 'Sign in on your Mac.' });
    // TODO: Wire browser Google sign-in via apps/broker once a web Google OAuth client ID is added to
    // apps/cloud GOOGLE_CLIENT_IDS and apps/broker returns an id_token to exchange at /v1/auth/google.
    return send(res, 501, { error: 'Browser Google sign-in is not configured yet. Use POST /api/cloud/token from this Mac.' });
  }

  return send(res, 404, { error: 'Not found' });
}
