import { ApiException } from '../../../../shared/errors/api-exception';
import { ErrorCode } from '../../../../shared/errors/error-codes';
import { OutboxService } from '../../../../shared/outbox/outbox.service';
import { User } from '../../domain/entities/user.entity';
import { AccountStatus, DevicePlatform, PreferredLanguage, PrimaryRole } from '../../domain/enums';
import { IAdminMfaRepository } from '../../domain/repositories/admin-mfa.repository';
import { ILoginHistoryRepository } from '../../domain/repositories/auth.repositories';
import { IExternalIdentityRepository } from '../../domain/repositories/external-identity.repository';
import { IRoleAssignmentRepository } from '../../domain/repositories/role-assignment.repository';
import { IUserRepository, NewUserData } from '../../domain/repositories/user.repository';
import { IOAuthVerifier, VerifiedOAuthIdentity } from '../ports/oauth-verifier.port';
import { IUnitOfWork } from '../ports/unit-of-work.port';
import { AdminMfaAuditor } from '../services/admin-mfa-auditor.service';
import { AdminMfaChallengeService } from '../services/admin-mfa-challenge.service';
import { AdminMfaPolicy } from '../services/admin-mfa-policy.service';
import { AuthSessionIssuerService } from '../services/auth-session-issuer.service';
import { GoogleSignInCommand } from './google-sign-in.command';

const CLIENT_ID = '1234-abc.apps.googleusercontent.com';
const SUBJECT = '110169484474386276334';
const deviceInfo = { fingerprint: 'fp-1', platform: DevicePlatform.WEB };
const SESSION = { accessToken: 'access', accessTokenExpiresAt: 1, refreshToken: 'r'.repeat(40), refreshTokenExpiresAt: new Date() };

function user(over: Partial<ReturnType<User['toProps']>> = {}): User {
  const now = new Date();
  return User.rehydrate({
    id: 'user-1',
    phone: null,
    email: 'abebe@example.com',
    passwordHash: 'hashed',
    primaryRole: PrimaryRole.CUSTOMER,
    status: AccountStatus.ACTIVE,
    preferredLanguage: PreferredLanguage.en,
    phoneVerifiedAt: null,
    emailVerifiedAt: now,
    faydaVerifiedAt: null,
    guardianId: null,
    permVersion: 1,
    deletionRequestedAt: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ...over,
  });
}

const identity = (over: Partial<VerifiedOAuthIdentity> = {}): VerifiedOAuthIdentity => ({
  provider: 'GOOGLE',
  subject: SUBJECT,
  email: 'Abebe@Example.com',
  emailVerified: true,
  ...over,
});

function build(opts: {
  clientId?: string | null;
  verified?: VerifiedOAuthIdentity | null | Error;
  linkedUserId?: string | null;
  linkedSubject?: string | null;
  byId?: User | null;
  byEmail?: User | null;
  admin?: boolean;
} = {}) {
  const verifier: IOAuthVerifier = {
    verifyGoogleIdToken: jest.fn(() =>
      opts.verified instanceof Error
        ? Promise.reject(opts.verified)
        : Promise.resolve(opts.verified === undefined ? identity() : opts.verified),
    ),
  };
  const created: User[] = [];
  const users = {
    findById: jest.fn().mockResolvedValue(opts.byId ?? null),
    findByEmail: jest.fn().mockResolvedValue(opts.byEmail ?? null),
    create: jest.fn((data: NewUserData) => {
      const u = user({ id: 'new-user', ...data, emailVerifiedAt: null });
      created.push(u);
      return Promise.resolve(u);
    }),
    save: jest.fn(),
  } as unknown as jest.Mocked<IUserRepository>;
  const externalIdentities: jest.Mocked<IExternalIdentityRepository> = {
    findUserId: jest.fn().mockResolvedValue(opts.linkedUserId ?? null),
    findSubject: jest.fn().mockResolvedValue(opts.linkedSubject ?? null),
    link: jest.fn(),
  };
  const roleAssignments = { assignByRoleKey: jest.fn() } as unknown as IRoleAssignmentRepository;
  const uow: IUnitOfWork = { run: jest.fn((work: (tx: unknown) => Promise<unknown>) => work('tx')) } as unknown as IUnitOfWork;
  const outbox = { write: jest.fn() } as unknown as OutboxService;
  const loginHistory: jest.Mocked<ILoginHistoryRepository> = { record: jest.fn(), listForUser: jest.fn() };
  const sessionIssuer = { issue: jest.fn().mockResolvedValue(SESSION) } as unknown as AuthSessionIssuerService;
  const mfaPolicy = { requiresMfa: jest.fn().mockResolvedValue(opts.admin === true) } as unknown as AdminMfaPolicy;
  const challenge = { mfaRequired: true, challenge: { type: 'TOTP', token: 't'.repeat(43), expiresAt: new Date() } };
  const mfaChallenges = { issue: jest.fn().mockResolvedValue(challenge) } as unknown as AdminMfaChallengeService;
  const mfa = { findCredential: jest.fn().mockResolvedValue({ userId: 'user-1' }) } as unknown as IAdminMfaRepository;
  const audit = { record: jest.fn() } as unknown as AdminMfaAuditor;

  const command = new GoogleSignInCommand(
    { clientId: opts.clientId === undefined ? CLIENT_ID : opts.clientId },
    verifier,
    users,
    externalIdentities,
    roleAssignments,
    uow,
    outbox,
    loginHistory,
    sessionIssuer,
    mfaPolicy,
    mfaChallenges,
    mfa,
    audit,
  );
  return { command, verifier, users, externalIdentities, roleAssignments, outbox, loginHistory, sessionIssuer, created, challenge };
}

async function expectCode(promise: Promise<unknown>, code: ErrorCode) {
  const err = await promise.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(ApiException);
  expect((err as ApiException).code).toBe(code);
}

describe('GoogleSignInCommand', () => {
  const input = { idToken: 'id-token', deviceInfo };

  it('tells the screen whether Google sign-in is on', () => {
    expect(build().command.config()).toEqual({ enabled: true, clientId: CLIENT_ID });
    expect(build({ clientId: null }).command.config()).toEqual({ enabled: false, clientId: null });
  });

  it('is unavailable when GOOGLE_CLIENT_ID is not set, without asking Google', async () => {
    const { command, verifier } = build({ clientId: null });
    await expectCode(command.execute(input), ErrorCode.DEPENDENCY_UNAVAILABLE);
    expect(verifier.verifyGoogleIdToken).not.toHaveBeenCalled();
  });

  it('checks the token against this client ID', async () => {
    const { command, verifier } = build({ linkedUserId: 'user-1', byId: user() });
    await command.execute(input);
    expect(verifier.verifyGoogleIdToken).toHaveBeenCalledWith('id-token', CLIENT_ID);
  });

  it('refuses an invalid token and records the failure', async () => {
    const { command, loginHistory, sessionIssuer } = build({ verified: null });
    await expectCode(command.execute(input), ErrorCode.AUTH_OAUTH_INVALID);
    expect(loginHistory.record).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'FAILED', failureReason: 'OAUTH_TOKEN_INVALID' }));
    expect(sessionIssuer.issue).not.toHaveBeenCalled();
  });

  it('is temporarily unavailable when Google cannot be reached', async () => {
    const { command } = build({ verified: new Error('offline') });
    await expectCode(command.execute(input), ErrorCode.DEPENDENCY_UNAVAILABLE);
  });

  it('refuses an address Google has not confirmed', async () => {
    const { command, users } = build({ verified: identity({ emailVerified: false }) });
    await expectCode(command.execute(input), ErrorCode.AUTH_OAUTH_INVALID);
    expect(users.findByEmail).not.toHaveBeenCalled();
  });

  it('signs in the account already linked to this Google account', async () => {
    const { command, sessionIssuer, externalIdentities, loginHistory } = build({ linkedUserId: 'user-1', byId: user() });
    await expect(command.execute(input)).resolves.toBe(SESSION);
    expect(externalIdentities.findUserId).toHaveBeenCalledWith('GOOGLE', SUBJECT);
    expect(externalIdentities.link).not.toHaveBeenCalled();
    expect(sessionIssuer.issue).toHaveBeenCalledWith(expect.objectContaining({ deviceInfo }));
    expect(loginHistory.record).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'SUCCESS', identifier: 'abebe@example.com' }));
  });

  it('links an existing account whose address is verified, by the normalized address', async () => {
    const existing = user();
    const { command, users, externalIdentities } = build({ byEmail: existing });
    await expect(command.execute(input)).resolves.toBe(SESSION);
    expect(users.findByEmail).toHaveBeenCalledWith('abebe@example.com');
    expect(externalIdentities.link).toHaveBeenCalledWith('user-1', 'GOOGLE', SUBJECT, 'tx');
    expect(users.save).not.toHaveBeenCalled();
    expect(existing.passwordHash).toBe('hashed');
  });

  it('activates a pending account and drops its unproven password', async () => {
    const pending = user({ status: AccountStatus.PENDING_VERIFICATION, emailVerifiedAt: null });
    const { command, users, externalIdentities } = build({ byEmail: pending });
    await expect(command.execute(input)).resolves.toBe(SESSION);
    expect(pending.status).toBe(AccountStatus.ACTIVE);
    expect(pending.emailVerifiedAt).toBeInstanceOf(Date);
    expect(pending.passwordHash).toBeNull();
    expect(users.save).toHaveBeenCalledWith(pending, 'tx');
    expect(externalIdentities.link).toHaveBeenCalled();
  });

  it('refuses an active account whose address was never verified', async () => {
    const { command, externalIdentities } = build({ byEmail: user({ emailVerifiedAt: null }) });
    await expectCode(command.execute(input), ErrorCode.AUTH_OAUTH_INVALID);
    expect(externalIdentities.link).not.toHaveBeenCalled();
  });

  it('refuses an account already linked to a different Google account', async () => {
    const { command, externalIdentities } = build({ byEmail: user(), linkedSubject: 'someone-else' });
    await expectCode(command.execute(input), ErrorCode.AUTH_OAUTH_INVALID);
    expect(externalIdentities.link).not.toHaveBeenCalled();
  });

  it('creates an active customer with no password and links it', async () => {
    const { command, users, created, externalIdentities, roleAssignments, outbox } = build();
    await expect(command.execute({ ...input, preferredLanguage: 'am' })).resolves.toBe(SESSION);
    expect(users.create).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'abebe@example.com',
        phone: null,
        passwordHash: null,
        primaryRole: PrimaryRole.CUSTOMER,
        preferredLanguage: PreferredLanguage.am,
      }),
      'tx',
    );
    const [account] = created;
    expect(account?.status).toBe(AccountStatus.ACTIVE);
    expect(account?.emailVerifiedAt).toBeInstanceOf(Date);
    expect(users.save).toHaveBeenCalledWith(account, 'tx');
    expect(roleAssignments.assignByRoleKey).toHaveBeenCalledWith('new-user', PrimaryRole.CUSTOMER, null, 'tx');
    expect(externalIdentities.link).toHaveBeenCalledWith('new-user', 'GOOGLE', SUBJECT, 'tx');
    expect(outbox.write).toHaveBeenCalled();
  });

  it('refuses a suspended account', async () => {
    const { command, sessionIssuer } = build({ linkedUserId: 'user-1', byId: user({ status: AccountStatus.SUSPENDED }) });
    await expectCode(command.execute(input), ErrorCode.AUTH_ACCOUNT_SUSPENDED);
    expect(sessionIssuer.issue).not.toHaveBeenCalled();
  });

  it('gives an administrator an MFA challenge, never a session', async () => {
    const { command, sessionIssuer, challenge } = build({ linkedUserId: 'user-1', byId: user(), admin: true });
    await expect(command.execute(input)).resolves.toBe(challenge);
    expect(sessionIssuer.issue).not.toHaveBeenCalled();
  });
});
