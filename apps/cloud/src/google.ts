// Google ID token verification using Google's JWKS and WebCrypto RS256.
import { unb64u } from './session.ts';

const GOOGLE_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const CERT_CACHE_TTL_MS = 60 * 60 * 1000;
const VALID_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface GoogleUser {
  sub: string;
  email: string;
  name?: string;
  picture?: string;
}

interface GoogleJwk extends JsonWebKey {
  kid?: string;
  kty?: string;
  alg?: string;
  use?: string;
}

interface CertCache {
  keys: GoogleJwk[];
  fetchedAt: number;
}

let certCache: CertCache | null = null;

export function clearCertCache(): void {
  certCache = null;
}

async function fetchGoogleCerts(forceRefresh = false): Promise<GoogleJwk[]> {
  const now = Date.now();
  if (!forceRefresh && certCache && now - certCache.fetchedAt < CERT_CACHE_TTL_MS) {
    return certCache.keys;
  }
  const response = await fetch(GOOGLE_CERTS_URL);
  if (!response.ok) {
    throw new Error('Could not fetch Google signing keys.');
  }
  const data = (await response.json()) as { keys?: GoogleJwk[] };
  if (!Array.isArray(data.keys)) {
    throw new Error('Google signing keys response was invalid.');
  }
  certCache = { keys: data.keys, fetchedAt: now };
  return data.keys;
}

function parseAllowedAudiences(clientIdsCsv: string | undefined): string[] {
  return (clientIdsCsv ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
}

export async function verifyGoogleIdToken(
  idToken: string,
  allowedClientIdsCsv: string | undefined,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<GoogleUser> {
  const audiences = parseAllowedAudiences(allowedClientIdsCsv);
  if (audiences.length === 0) {
    throw new Error('Google sign-in is not configured.');
  }

  const parts = idToken.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw new Error('Invalid Google ID token.');
  }
  const [headerB64, payloadB64, sigB64] = parts;

  let header: { alg?: string; kid?: string };
  let payload: {
    iss?: string;
    aud?: string;
    sub?: string;
    email?: string;
    email_verified?: boolean;
    exp?: number;
    name?: string;
    picture?: string;
  };
  let sigBytes: Uint8Array<ArrayBuffer>;

  try {
    header = JSON.parse(decoder.decode(unb64u(headerB64)));
    payload = JSON.parse(decoder.decode(unb64u(payloadB64)));
    sigBytes = unb64u(sigB64);
  } catch {
    throw new Error('Invalid Google ID token.');
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Unsupported Google ID token.');
  }

  let keys = await fetchGoogleCerts();
  let jwk = keys.find(k => k.kid === header.kid && k.kty === 'RSA');
  if (!jwk) {
    keys = await fetchGoogleCerts(true);
    jwk = keys.find(k => k.kid === header.kid && k.kty === 'RSA');
  }
  if (!jwk) {
    throw new Error('Unknown Google signing key.');
  }

  let cryptoKey: CryptoKey;
  try {
    cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
  } catch {
    throw new Error('Invalid Google signing key.');
  }

  const verified = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    sigBytes,
    encoder.encode(`${headerB64}.${payloadB64}`),
  );
  if (!verified) {
    throw new Error('Invalid Google ID token signature.');
  }

  if (typeof payload.iss !== 'string' || !VALID_ISSUERS.has(payload.iss)) {
    throw new Error('Invalid Google ID token issuer.');
  }
  if (typeof payload.aud !== 'string' || !audiences.includes(payload.aud)) {
    throw new Error('Google ID token audience is not allowed.');
  }
  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp <= nowSeconds) {
    throw new Error('Google ID token has expired.');
  }
  if (payload.email_verified !== true) {
    throw new Error('Google account email is not verified.');
  }
  if (typeof payload.sub !== 'string' || !payload.sub || typeof payload.email !== 'string' || !payload.email) {
    throw new Error('Google ID token is missing account details.');
  }

  return {
    sub: payload.sub,
    email: payload.email,
    ...(typeof payload.name === 'string' && payload.name ? { name: payload.name } : {}),
    ...(typeof payload.picture === 'string' && payload.picture ? { picture: payload.picture } : {}),
  };
}
