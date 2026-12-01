import { generateKeyPairSync, KeyObject, sign } from 'node:crypto';
import { FetchedKeys, GoogleOAuthVerifier } from './google-oauth.verifier';

const AUDIENCE = '1234-abc.apps.googleusercontent.com';
const NOW = Date.UTC(2026, 11, 1, 12, 0, 0);
const nowSeconds = NOW / 1000;

function keyPair(kid: string) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { kid, privateKey, jwk: { ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' } };
}

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

function token(
  privateKey: KeyObject,
  claims: Record<string, unknown>,
  header: Record<string, unknown> = {},
): string {
  const head = b64({ alg: 'RS256', typ: 'JWT', ...header });
  const body = b64(claims);
  const signature = sign('RSA-SHA256', Buffer.from(`${head}.${body}`), privateKey).toString('base64url');
  return `${head}.${body}.${signature}`;
}

const goodClaims = (over: Record<string, unknown> = {}) => ({
  iss: 'https://accounts.google.com',
  aud: AUDIENCE,
  sub: '110169484474386276334',
  email: 'abebe@example.com',
  email_verified: true,
  iat: nowSeconds - 10,
  exp: nowSeconds + 3600,
  ...over,
});

describe('GoogleOAuthVerifier', () => {
  const a = keyPair('key-a');
  const b = keyPair('key-b');

  function build(keys = [a.jwk], now = () => NOW) {
    const fetchKeys = jest.fn<Promise<FetchedKeys>, []>().mockResolvedValue({ keys: keys as FetchedKeys['keys'] });
    return { verifier: new GoogleOAuthVerifier({ fetchKeys, now }), fetchKeys };
  }

  it('accepts a token Google signed for this client and returns the account', async () => {
    const { verifier } = build();
    await expect(verifier.verifyGoogleIdToken(token(a.privateKey, goodClaims(), { kid: 'key-a' }), AUDIENCE)).resolves.toEqual({
      provider: 'GOOGLE',
      subject: '110169484474386276334',
      email: 'abebe@example.com',
      emailVerified: true,
    });
  });

  it('reports an address Google did not confirm', async () => {
    const { verifier } = build();
    const result = await verifier.verifyGoogleIdToken(
      token(a.privateKey, goodClaims({ email_verified: false }), { kid: 'key-a' }),
      AUDIENCE,
    );
    expect(result?.emailVerified).toBe(false);
  });

  it.each([
    ['another app', { aud: 'other.apps.googleusercontent.com' }],
    ['another issuer', { iss: 'https://evil.example.com' }],
    ['an expired token', { exp: nowSeconds - 120 }],
    ['a token issued in the future', { iat: nowSeconds + 600 }],
    ['no subject', { sub: '' }],
    ['no e-mail', { email: undefined }],
  ])('refuses %s', async (_label, over) => {
    const { verifier } = build();
    await expect(verifier.verifyGoogleIdToken(token(a.privateKey, goodClaims(over), { kid: 'key-a' }), AUDIENCE)).resolves.toBeNull();
  });

  it('refuses a token signed with a key Google did not publish', async () => {
    const { verifier } = build();
    await expect(verifier.verifyGoogleIdToken(token(b.privateKey, goodClaims(), { kid: 'key-a' }), AUDIENCE)).resolves.toBeNull();
  });

  it('refuses another algorithm and malformed tokens', async () => {
    const { verifier } = build();
    await expect(verifier.verifyGoogleIdToken(token(a.privateKey, goodClaims(), { kid: 'key-a', alg: 'none' }), AUDIENCE)).resolves.toBeNull();
    await expect(verifier.verifyGoogleIdToken('not-a-token', AUDIENCE)).resolves.toBeNull();
    await expect(verifier.verifyGoogleIdToken('a.b.c', AUDIENCE)).resolves.toBeNull();
  });

  it('caches the keys and refetches once for a new key id', async () => {
    const { verifier, fetchKeys } = build([a.jwk]);
    await verifier.verifyGoogleIdToken(token(a.privateKey, goodClaims(), { kid: 'key-a' }), AUDIENCE);
    await verifier.verifyGoogleIdToken(token(a.privateKey, goodClaims(), { kid: 'key-a' }), AUDIENCE);
    expect(fetchKeys).toHaveBeenCalledTimes(1);

    let clock = NOW + 2 * 60 * 1000;
    const rotated = new GoogleOAuthVerifier({
      fetchKeys: jest.fn<Promise<FetchedKeys>, []>()
        .mockResolvedValueOnce({ keys: [a.jwk] as FetchedKeys['keys'] })
        .mockResolvedValueOnce({ keys: [a.jwk, b.jwk] as FetchedKeys['keys'] }),
      now: () => clock,
    });
    await rotated.verifyGoogleIdToken(token(a.privateKey, goodClaims(), { kid: 'key-a' }), AUDIENCE);
    clock += 2 * 60 * 1000;
    await expect(rotated.verifyGoogleIdToken(token(b.privateKey, goodClaims({ iat: clock / 1000 - 10, exp: clock / 1000 + 3600 }), { kid: 'key-b' }), AUDIENCE)).resolves.not.toBeNull();
  });

  it('rejects when Google cannot be reached', async () => {
    const verifier = new GoogleOAuthVerifier({ fetchKeys: () => Promise.reject(new Error('offline')), now: () => NOW });
    await expect(verifier.verifyGoogleIdToken(token(a.privateKey, goodClaims(), { kid: 'key-a' }), AUDIENCE)).rejects.toThrow('offline');
  });
});
