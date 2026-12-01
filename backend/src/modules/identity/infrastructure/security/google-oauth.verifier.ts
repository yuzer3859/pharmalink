import { createPublicKey, KeyObject, verify, type JsonWebKey } from 'node:crypto';
import { IOAuthVerifier, VerifiedOAuthIdentity } from '../../application/ports/oauth-verifier.port';

export const GOOGLE_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
/** Clock difference tolerated between this server and Google. */
const SKEW_SECONDS = 60;
const DEFAULT_KEYS_TTL_MS = 60 * 60 * 1000;
/** An unknown key id refetches the key set at most this often (Google rotates keys rarely). */
const REFETCH_FLOOR_MS = 60 * 1000;
const FETCH_TIMEOUT_MS = 5000;
const MAX_TOKEN_LENGTH = 4096;

export interface FetchedKeys {
  keys: Array<JsonWebKey & { kid?: string }>;
  /** How long the response may be cached (from `Cache-Control: max-age`), when known. */
  maxAgeMs?: number;
}

export interface GoogleOAuthVerifierDeps {
  fetchKeys?: () => Promise<FetchedKeys>;
  now?: () => number;
}

async function fetchGoogleKeys(): Promise<FetchedKeys> {
  const response = await fetch(GOOGLE_CERTS_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`Google signing keys answered ${response.status}`);
  const body = (await response.json()) as { keys?: unknown };
  if (!Array.isArray(body.keys)) throw new Error('Google signing keys: unexpected response');
  const maxAge = /max-age=(\d+)/.exec(response.headers.get('cache-control') ?? '')?.[1];
  return { keys: body.keys as FetchedKeys['keys'], maxAgeMs: maxAge ? Number(maxAge) * 1000 : undefined };
}

function decodeJson(part: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Work 195 — `GoogleOAuthVerifier` (module-01 §15). Verifies a Google Identity Services ID token
 * the way Google documents it: an RS256 signature by one of Google's published keys, issuer
 * accounts.google.com, audience = our client ID, not expired. Keys are cached for as long as
 * Google's `Cache-Control` allows. Nothing about the token is logged.
 */
export class GoogleOAuthVerifier implements IOAuthVerifier {
  private readonly fetchKeys: () => Promise<FetchedKeys>;
  private readonly now: () => number;
  private keys = new Map<string, KeyObject>();
  private keysExpireAt = 0;
  private lastFetchAt = Number.NEGATIVE_INFINITY;
  private inflight: Promise<void> | null = null;

  constructor(deps: GoogleOAuthVerifierDeps = {}) {
    this.fetchKeys = deps.fetchKeys ?? fetchGoogleKeys;
    this.now = deps.now ?? Date.now;
  }

  async verifyGoogleIdToken(idToken: string, audience: string): Promise<VerifiedOAuthIdentity | null> {
    if (typeof idToken !== 'string' || idToken.length > MAX_TOKEN_LENGTH) return null;
    const parts = idToken.split('.');
    if (parts.length !== 3) return null;
    const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];
    const header = decodeJson(headerPart);
    const claims = decodeJson(payloadPart);
    if (!header || !claims || header.alg !== 'RS256' || typeof header.kid !== 'string') return null;

    const key = await this.keyFor(header.kid);
    if (!key) return null;
    const signed = verify(
      'RSA-SHA256',
      Buffer.from(`${headerPart}.${payloadPart}`),
      key,
      Buffer.from(signaturePart, 'base64url'),
    );
    if (!signed) return null;

    const nowSeconds = this.now() / 1000;
    if (typeof claims.iss !== 'string' || !ISSUERS.has(claims.iss)) return null;
    const aud = claims.aud;
    if (!(aud === audience || (Array.isArray(aud) && aud.includes(audience)))) return null;
    if (typeof claims.exp !== 'number' || claims.exp + SKEW_SECONDS < nowSeconds) return null;
    if (typeof claims.iat === 'number' && claims.iat - SKEW_SECONDS > nowSeconds) return null;
    if (typeof claims.sub !== 'string' || !claims.sub || typeof claims.email !== 'string' || !claims.email) {
      return null;
    }
    return {
      provider: 'GOOGLE',
      subject: claims.sub,
      email: claims.email,
      emailVerified: claims.email_verified === true || claims.email_verified === 'true',
    };
  }

  /** The key with this id, refreshing the cached set when it has expired or doesn't know the id. */
  private async keyFor(kid: string): Promise<KeyObject | null> {
    const now = this.now();
    if (now >= this.keysExpireAt || (!this.keys.has(kid) && now - this.lastFetchAt >= REFETCH_FLOOR_MS)) {
      await this.refresh();
    }
    return this.keys.get(kid) ?? null;
  }

  private refresh(): Promise<void> {
    if (!this.inflight) {
      this.inflight = (async () => {
        try {
          const fetched = await this.fetchKeys();
          const next = new Map<string, KeyObject>();
          for (const jwk of fetched.keys) {
            if (typeof jwk.kid !== 'string' || jwk.kty !== 'RSA') continue;
            try {
              next.set(jwk.kid, createPublicKey({ key: jwk, format: 'jwk' }));
            } catch {
              // A key this runtime can't read is skipped; tokens signed with it are refused.
            }
          }
          const now = this.now();
          this.keys = next;
          this.lastFetchAt = now;
          this.keysExpireAt = now + (fetched.maxAgeMs ?? DEFAULT_KEYS_TTL_MS);
        } finally {
          this.inflight = null;
        }
      })();
    }
    return this.inflight;
  }
}
