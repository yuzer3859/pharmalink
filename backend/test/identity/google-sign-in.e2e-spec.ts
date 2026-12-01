import request from 'supertest';
import { IOAuthVerifier, OAUTH_VERIFIER, VerifiedOAuthIdentity } from '../../src/modules/identity/application/ports/oauth-verifier.port';
import { AccountStatus } from '../../src/modules/identity/domain/enums';
import { GOOGLE_SIGN_IN_SETTINGS } from '../../src/modules/identity/domain/google-sign-in-settings';
import { auth, body, DEVICE, errorOf } from '../support/fixtures';
import { closeTestApp, createTestApp, TestContext } from '../support/test-app';

const CLIENT_ID = '1234-e2e.apps.googleusercontent.com';

/** Stands in for Google: each test token names the account it vouches for. */
const googleAccounts = new Map<string, VerifiedOAuthIdentity>();
const fakeGoogle: IOAuthVerifier = {
  verifyGoogleIdToken: (idToken, audience) =>
    Promise.resolve(audience === CLIENT_ID ? googleAccounts.get(idToken) ?? null : null),
};

/** Work 195: "Continue with Google" (module-01 F-LOG-03, `POST /auth/login/google`). */
describe('Google sign-in (e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp([
      { provide: GOOGLE_SIGN_IN_SETTINGS, useValue: { clientId: CLIENT_ID } },
      { provide: OAUTH_VERIFIER, useValue: fakeGoogle },
    ]);
  });

  afterAll(async () => {
    await closeTestApp(ctx);
  });

  beforeEach(async () => {
    await ctx.reset();
    googleAccounts.clear();
  });

  const signIn = (idToken: string) =>
    request(ctx.server).post('/auth/login/google').send({ idToken, deviceInfo: DEVICE, preferredLanguage: 'am' });

  it('tells the sign-in screen which Google client to use', async () => {
    const res = await request(ctx.server).get('/auth/google/config').expect(200);
    expect(body(res)).toEqual({ enabled: true, clientId: CLIENT_ID });
  });

  it('creates an active customer on first sign-in and signs the same account in afterwards', async () => {
    googleAccounts.set('token-new-customer-0001', {
      provider: 'GOOGLE',
      subject: 'google-sub-1',
      email: 'New.Customer@Example.com',
      emailVerified: true,
    });

    const first = body(await signIn('token-new-customer-0001').expect(200));
    expect(typeof first.accessToken).toBe('string');

    const me = body(await request(ctx.server).get('/users/me').set(...auth(first.accessToken as string)).expect(200));
    expect(me).toMatchObject({ email: 'new.customer@example.com', primaryRole: 'CUSTOMER' });

    const stored = await ctx.prisma.user.findUniqueOrThrow({
      where: { email: 'new.customer@example.com' },
      include: { externalIdentities: true, userRoles: { include: { role: true } } },
    });
    expect(stored.status).toBe(AccountStatus.ACTIVE);
    expect(stored.passwordHash).toBeNull();
    expect(stored.emailVerifiedAt).not.toBeNull();
    expect(stored.preferredLanguage).toBe('am');
    expect(stored.externalIdentities.map((x) => [x.provider, x.subject])).toEqual([['GOOGLE', 'google-sub-1']]);
    expect(stored.userRoles.map((ur) => ur.role.key)).toEqual(['CUSTOMER']);

    // Nothing to verify: no code goes out when the registration event is relayed.
    await ctx.drainOutbox();
    expect(ctx.notifications.sent).toHaveLength(0);

    await signIn('token-new-customer-0001').expect(200);
    expect(await ctx.prisma.user.count({ where: { email: 'new.customer@example.com' } })).toBe(1);
  });

  it('refuses a token Google did not issue for this app', async () => {
    const res = await signIn('token-nobody-knows-0001').expect(401);
    expect(errorOf(res).code).toBe('AUTH_OAUTH_INVALID');
  });
});
