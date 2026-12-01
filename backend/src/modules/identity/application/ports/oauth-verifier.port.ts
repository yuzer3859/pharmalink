export const OAUTH_VERIFIER = Symbol('OAUTH_VERIFIER');

/** The account an outside provider vouched for (module-01 §11.2 `POST /auth/login/google`). */
export interface VerifiedOAuthIdentity {
  provider: 'GOOGLE';
  /** The provider's stable account id (Google's `sub`). */
  subject: string;
  email: string;
  /** True only when the provider says it has confirmed the address. */
  emailVerified: boolean;
}

/**
 * Checks a sign-in token issued by an outside provider (module-01 §15 `IOAuthVerifier`).
 * Resolves null for a token that is not valid for `audience` (forged, expired, for another app);
 * rejects only when the provider itself can't be reached, so the caller can tell the two apart.
 */
export interface IOAuthVerifier {
  verifyGoogleIdToken(idToken: string, audience: string): Promise<VerifiedOAuthIdentity | null>;
}
