// Session tokens signed with HMAC-SHA256 using WebCrypto (no runtime dependencies).
// Format: base64url(JSON {sub, email, exp}) + "." + base64url(HMAC-SHA256)

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

export interface SessionPayload {
  sub: string;
  email: string;
  exp: number;
}

export function b64u(data: ArrayBuffer | Uint8Array): string {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function unb64u(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function importHmacKey(secret: string, usage: 'sign' | 'verify'): Promise<CryptoKey> {
  if (!secret) throw new Error('SESSION_SECRET is missing.');
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
}

export async function signSession(
  secret: string,
  user: { sub: string; email: string },
  ttlSeconds = SESSION_TTL_SECONDS,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<string> {
  const payload: SessionPayload = { sub: user.sub, email: user.email, exp: nowSeconds + ttlSeconds };
  const body = b64u(encoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret, 'sign');
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(body));
  return `${body}.${b64u(sig)}`;
}

export async function verifySession(
  secret: string,
  token: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<SessionPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [body, sigB64] = parts;

  let sigBytes: Uint8Array<ArrayBuffer>;
  try {
    sigBytes = unb64u(sigB64);
  } catch {
    return null;
  }

  try {
    const key = await importHmacKey(secret, 'verify');
    const valid = await crypto.subtle.verify('HMAC', key, sigBytes, encoder.encode(body));
    if (!valid) return null;

    const parsed = JSON.parse(decoder.decode(unb64u(body))) as Partial<SessionPayload>;
    if (
      typeof parsed.sub !== 'string' || !parsed.sub ||
      typeof parsed.email !== 'string' || !parsed.email ||
      typeof parsed.exp !== 'number' || !Number.isFinite(parsed.exp)
    ) {
      return null;
    }
    if (parsed.exp <= nowSeconds) return null;
    return { sub: parsed.sub, email: parsed.email, exp: parsed.exp };
  } catch {
    return null;
  }
}
