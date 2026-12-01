/** Work 195: whether "Continue with Google" is offered, and for which Google OAuth client. */
export interface GoogleSignInSettings {
  /** The Google OAuth web client ID (`….apps.googleusercontent.com`); null turns Google sign-in off. */
  clientId: string | null;
}

export const GOOGLE_SIGN_IN_SETTINGS = Symbol('GOOGLE_SIGN_IN_SETTINGS');

const CLIENT_ID = /^[A-Za-z0-9-]+\.apps\.googleusercontent\.com$/;

/**
 * `GOOGLE_CLIENT_ID`: empty (the default) leaves Google sign-in off. Checked at start-up, so a
 * mistyped value fails fast instead of every sign-in failing later. The client ID is public (the
 * browser shows it to Google); there is no client secret, because only ID tokens are verified.
 */
export function resolveGoogleSignInSettings(read: (key: string) => unknown): GoogleSignInSettings {
  const raw = read('GOOGLE_CLIENT_ID');
  const clientId = typeof raw === 'string' ? raw.trim() : '';
  if (!clientId) return { clientId: null };
  if (!CLIENT_ID.test(clientId)) {
    throw new Error('GOOGLE_CLIENT_ID must be a Google OAuth web client ID (ending in .apps.googleusercontent.com).');
  }
  return { clientId };
}
