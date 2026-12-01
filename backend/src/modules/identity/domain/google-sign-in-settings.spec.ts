import { resolveGoogleSignInSettings } from './google-sign-in-settings';

describe('resolveGoogleSignInSettings', () => {
  const read = (value: unknown) => (key: string) => (key === 'GOOGLE_CLIENT_ID' ? value : undefined);

  it('is off when GOOGLE_CLIENT_ID is empty or missing', () => {
    expect(resolveGoogleSignInSettings(read(undefined))).toEqual({ clientId: null });
    expect(resolveGoogleSignInSettings(read('  '))).toEqual({ clientId: null });
  });

  it('accepts a Google web client ID', () => {
    expect(resolveGoogleSignInSettings(read(' 1234-abc.apps.googleusercontent.com '))).toEqual({
      clientId: '1234-abc.apps.googleusercontent.com',
    });
  });

  it('fails at start-up on anything else', () => {
    expect(() => resolveGoogleSignInSettings(read('my-client-secret'))).toThrow('GOOGLE_CLIENT_ID');
  });
});
