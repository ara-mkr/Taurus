import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { clearCertCache, verifyGoogleIdToken } from '../src/google.ts';
import { b64u, signSession, verifySession } from '../src/session.ts';

const encoder = new TextEncoder();
const SESSION_SECRET = 'test-session-secret-at-least-32-chars-long';
const CLIENT_ID = '1234567890-test.apps.googleusercontent.com';

async function generateRsaKeyPair(kid: string) {
  const pair = (await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey & {
    kid?: string;
    alg?: string;
    use?: string;
  };
  jwk.kid = kid;
  jwk.alg = 'RS256';
  jwk.use = 'sig';
  return { privateKey: pair.privateKey, jwk };
}

async function signJwt(
  privateKey: CryptoKey,
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
): Promise<string> {
  const h = b64u(encoder.encode(JSON.stringify(header)));
  const p = b64u(encoder.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, encoder.encode(`${h}.${p}`));
  return `${h}.${p}.${b64u(sig)}`;
}

describe('session tokens', () => {
  it('signs and verifies a valid 30-day session token', async () => {
    const now = 1_700_000_000;
    const token = await signSession(SESSION_SECRET, { sub: 'google-sub-1', email: 'owner@example.com' }, undefined, now);
    const verified = await verifySession(SESSION_SECRET, token, now + 60);
    assert.deepEqual(verified, {
      sub: 'google-sub-1',
      email: 'owner@example.com',
      exp: now + 30 * 24 * 60 * 60,
    });
  });

  it('rejects an expired session token', async () => {
    const now = 1_700_000_000;
    const token = await signSession(SESSION_SECRET, { sub: 'google-sub-1', email: 'owner@example.com' }, 60, now);
    assert.equal(await verifySession(SESSION_SECRET, token, now + 60), null);
    assert.equal(await verifySession(SESSION_SECRET, token, now + 120), null);
  });

  it('rejects a session token with a bad signature or wrong secret', async () => {
    const now = 1_700_000_000;
    const token = await signSession(SESSION_SECRET, { sub: 'google-sub-1', email: 'owner@example.com' }, 3600, now);
    const [body, sig] = token.split('.');
    const tampered = `${body}.${sig.slice(0, -1)}${sig.endsWith('a') ? 'b' : 'a'}`;
    assert.equal(await verifySession(SESSION_SECRET, tampered, now), null);
    assert.equal(await verifySession('different-secret-that-is-also-long-enough', token, now), null);
  });
});

describe('Google ID token verification', () => {
  const realFetch = globalThis.fetch;

  beforeEach(() => {
    clearCertCache();
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('verifies a valid Google ID token against JWKS', async () => {
    const { privateKey, jwk } = await generateRsaKeyPair('test-kid-1');
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      assert.equal(String(input), 'https://www.googleapis.com/oauth2/v3/certs');
      return Response.json({ keys: [jwk] });
    }) as typeof fetch;

    const now = 1_700_000_000;
    const idToken = await signJwt(
      privateKey,
      { alg: 'RS256', kid: 'test-kid-1', typ: 'JWT' },
      {
        iss: 'https://accounts.google.com',
        aud: CLIENT_ID,
        sub: 'google-user-42',
        email: 'akhil@example.com',
        email_verified: true,
        name: 'Akhil',
        picture: 'https://example.com/avatar.png',
        exp: now + 3600,
      },
    );

    const user = await verifyGoogleIdToken(idToken, `other.apps.googleusercontent.com, ${CLIENT_ID}`, now);
    assert.deepEqual(user, {
      sub: 'google-user-42',
      email: 'akhil@example.com',
      name: 'Akhil',
      picture: 'https://example.com/avatar.png',
    });
  });

  it('rejects a token with a wrong audience', async () => {
    const { privateKey, jwk } = await generateRsaKeyPair('test-kid-1');
    globalThis.fetch = (async () => Response.json({ keys: [jwk] })) as typeof fetch;

    const now = 1_700_000_000;
    const idToken = await signJwt(
      privateKey,
      { alg: 'RS256', kid: 'test-kid-1' },
      {
        iss: 'accounts.google.com',
        aud: 'wrong-client.apps.googleusercontent.com',
        sub: 'google-user-42',
        email: 'akhil@example.com',
        email_verified: true,
        exp: now + 3600,
      },
    );

    await assert.rejects(() => verifyGoogleIdToken(idToken, CLIENT_ID, now), /audience/i);
  });

  it('rejects an expired token', async () => {
    const { privateKey, jwk } = await generateRsaKeyPair('test-kid-1');
    globalThis.fetch = (async () => Response.json({ keys: [jwk] })) as typeof fetch;

    const now = 1_700_000_000;
    const idToken = await signJwt(
      privateKey,
      { alg: 'RS256', kid: 'test-kid-1' },
      {
        iss: 'https://accounts.google.com',
        aud: CLIENT_ID,
        sub: 'google-user-42',
        email: 'akhil@example.com',
        email_verified: true,
        exp: now - 10,
      },
    );

    await assert.rejects(() => verifyGoogleIdToken(idToken, CLIENT_ID, now), /expired/i);
  });

  it('rejects a token with a bad signature', async () => {
    const { jwk } = await generateRsaKeyPair('test-kid-1');
    const otherKey = await generateRsaKeyPair('test-kid-1');
    globalThis.fetch = (async () => Response.json({ keys: [jwk] })) as typeof fetch;

    const now = 1_700_000_000;
    const idToken = await signJwt(
      otherKey.privateKey,
      { alg: 'RS256', kid: 'test-kid-1' },
      {
        iss: 'https://accounts.google.com',
        aud: CLIENT_ID,
        sub: 'google-user-42',
        email: 'akhil@example.com',
        email_verified: true,
        exp: now + 3600,
      },
    );

    await assert.rejects(() => verifyGoogleIdToken(idToken, CLIENT_ID, now), /signature/i);
  });
});
