import { Inject, Injectable } from '@nestjs/common';
import { OutboxService } from '../../../../shared/outbox/outbox.service';
import { User } from '../../domain/entities/user.entity';
import { AccountStatus, LoginOutcome, PreferredLanguage, PrimaryRole } from '../../domain/enums';
import { IdentityErrors } from '../../domain/errors';
import { userRegisteredEvent } from '../../domain/events';
import { GOOGLE_SIGN_IN_SETTINGS, GoogleSignInSettings } from '../../domain/google-sign-in-settings';
import {
  ADMIN_MFA_REPOSITORY,
  IAdminMfaRepository,
} from '../../domain/repositories/admin-mfa.repository';
import {
  DeviceInfo,
  ILoginHistoryRepository,
  LOGIN_HISTORY_REPOSITORY,
} from '../../domain/repositories/auth.repositories';
import {
  EXTERNAL_IDENTITY_REPOSITORY,
  IExternalIdentityRepository,
} from '../../domain/repositories/external-identity.repository';
import {
  IRoleAssignmentRepository,
  ROLE_ASSIGNMENT_REPOSITORY,
} from '../../domain/repositories/role-assignment.repository';
import { IUserRepository, USER_REPOSITORY } from '../../domain/repositories/user.repository';
import { Email } from '../../domain/value-objects/email';
import { IOAuthVerifier, OAUTH_VERIFIER, VerifiedOAuthIdentity } from '../ports/oauth-verifier.port';
import { IUnitOfWork, UNIT_OF_WORK } from '../ports/unit-of-work.port';
import { AdminMfaAuditor } from '../services/admin-mfa-auditor.service';
import { AdminMfaChallengeService } from '../services/admin-mfa-challenge.service';
import { AdminMfaPolicy } from '../services/admin-mfa-policy.service';
import { AuthSessionIssuerService } from '../services/auth-session-issuer.service';
import { LoginUserOutput } from './login-user.command';

export interface GoogleSignInInput {
  idToken: string;
  deviceInfo: DeviceInfo;
  /** Used only when the sign-in creates the account. */
  preferredLanguage?: 'am' | 'en';
  ip?: string | null;
  userAgent?: string | null;
}

/**
 * Work 195 — "Continue with Google" (module-01 F-LOG-03, §11.2 `POST /auth/login/google`).
 *
 * The browser gets an ID token from Google; the server checks it and signs the person in:
 *  1. An account already linked to this Google account signs in.
 *  2. Otherwise an account with the same e-mail address is linked, but only when that address is
 *     proven: verified on our side, or still waiting for verification (then Google's
 *     confirmation verifies it and the unproven password is dropped, see
 *     `User.confirmEmailThroughProvider`). An active account whose address was never verified is
 *     refused: it may not belong to the Google account's owner.
 *  3. Otherwise a new, already-active CUSTOMER account is created, with no password.
 *
 * Google must say it confirmed the address. Account status and administrator MFA apply exactly as
 * in password login: a suspended account is refused and an administrator gets an MFA challenge,
 * never a session.
 */
@Injectable()
export class GoogleSignInCommand {
  constructor(
    @Inject(GOOGLE_SIGN_IN_SETTINGS) private readonly settings: GoogleSignInSettings,
    @Inject(OAUTH_VERIFIER) private readonly verifier: IOAuthVerifier,
    @Inject(USER_REPOSITORY) private readonly users: IUserRepository,
    @Inject(EXTERNAL_IDENTITY_REPOSITORY) private readonly externalIdentities: IExternalIdentityRepository,
    @Inject(ROLE_ASSIGNMENT_REPOSITORY) private readonly roleAssignments: IRoleAssignmentRepository,
    @Inject(UNIT_OF_WORK) private readonly uow: IUnitOfWork,
    private readonly outbox: OutboxService,
    @Inject(LOGIN_HISTORY_REPOSITORY) private readonly loginHistory: ILoginHistoryRepository,
    private readonly sessionIssuer: AuthSessionIssuerService,
    private readonly mfaPolicy: AdminMfaPolicy,
    private readonly mfaChallenges: AdminMfaChallengeService,
    @Inject(ADMIN_MFA_REPOSITORY) private readonly mfa: IAdminMfaRepository,
    private readonly audit: AdminMfaAuditor,
  ) {}

  /** What the sign-in screen needs to show the Google button; the client ID is public. */
  config(): { enabled: boolean; clientId: string | null } {
    return { enabled: this.settings.clientId !== null, clientId: this.settings.clientId };
  }

  async execute(input: GoogleSignInInput): Promise<LoginUserOutput> {
    const clientId = this.settings.clientId;
    if (!clientId) throw IdentityErrors.oauthUnavailable('NOT_CONFIGURED');

    let identity: VerifiedOAuthIdentity | null;
    try {
      identity = await this.verifier.verifyGoogleIdToken(input.idToken, clientId);
    } catch {
      throw IdentityErrors.oauthUnavailable('PROVIDER_UNREACHABLE');
    }
    if (!identity) return this.refuse(input, 'OAUTH_TOKEN_INVALID');

    let email: Email;
    try {
      email = Email.create(identity.email);
    } catch {
      return this.refuse(input, 'OAUTH_EMAIL_INVALID');
    }
    if (!identity.emailVerified) return this.refuse(input, 'OAUTH_EMAIL_UNVERIFIED', null, email.value);

    const user = await this.resolveAccount(input, identity.subject, email);

    try {
      user.assertCanAuthenticate();
    } catch (err) {
      await this.recordFailure(input, 'ACCOUNT_STATUS', user.id, email.value);
      throw err;
    }

    if (await this.mfaPolicy.requiresMfa(user.id)) {
      const enrolled = (await this.mfa.findCredential(user.id)) !== null;
      const challenge = await this.mfaChallenges.issue(user.id, enrolled ? 'VERIFY' : 'ENROLL');
      await this.loginHistory.record({
        userId: user.id,
        identifier: email.value,
        deviceId: null,
        ip: input.ip ?? null,
        userAgent: input.userAgent ?? null,
        outcome: LoginOutcome.MFA_REQUIRED,
        failureReason: enrolled ? null : 'MFA_NOT_ENROLLED',
      });
      await this.audit.record({
        actorUserId: user.id,
        action: 'identity.mfa.challenge_issued',
        resourceType: 'user',
        resourceId: user.id,
        context: { purpose: enrolled ? 'VERIFY' : 'ENROLL', method: 'GOOGLE' },
        ip: input.ip ?? null,
      });
      return challenge;
    }

    const tokens = await this.sessionIssuer.issue({
      user,
      deviceInfo: input.deviceInfo,
      ip: input.ip ?? null,
      userAgent: input.userAgent ?? null,
    });
    await this.loginHistory.record({
      userId: user.id,
      identifier: email.value,
      deviceId: null,
      ip: input.ip ?? null,
      userAgent: input.userAgent ?? null,
      outcome: LoginOutcome.SUCCESS,
    });
    return tokens;
  }

  /** The linked account, an existing account by proven address (now linked), or a new customer. */
  private async resolveAccount(input: GoogleSignInInput, subject: string, email: Email): Promise<User> {
    const linkedUserId = await this.externalIdentities.findUserId('GOOGLE', subject);
    if (linkedUserId) {
      const linked = await this.users.findById(linkedUserId);
      if (!linked) return this.refuse(input, 'OAUTH_ACCOUNT_MISSING', null, email.value);
      return linked;
    }

    const existing = await this.users.findByEmail(email.value);
    if (existing) {
      const otherSubject = await this.externalIdentities.findSubject(existing.id, 'GOOGLE');
      if (otherSubject && otherSubject !== subject) {
        return this.refuse(input, 'OAUTH_ACCOUNT_CONFLICT', existing.id, email.value);
      }
      const pending = existing.status === AccountStatus.PENDING_VERIFICATION;
      if (!pending && !existing.emailVerifiedAt) {
        return this.refuse(input, 'OAUTH_EMAIL_NOT_PROVEN', existing.id, email.value);
      }
      if (pending) {
        // Only a pending account changes here; any other status is judged by assertCanAuthenticate.
        existing.confirmEmailThroughProvider();
      }
      await this.uow.run(async (tx) => {
        if (pending) await this.users.save(existing, tx);
        await this.externalIdentities.link(existing.id, 'GOOGLE', subject, tx);
      });
      return existing;
    }

    return this.uow.run(async (tx) => {
      const created = await this.users.create(
        {
          phone: null,
          email: email.value,
          passwordHash: null,
          primaryRole: PrimaryRole.CUSTOMER,
          status: AccountStatus.PENDING_VERIFICATION,
          preferredLanguage: input.preferredLanguage === 'am' ? PreferredLanguage.am : PreferredLanguage.en,
        },
        tx,
      );
      // Google confirmed the address: the account starts active, with nothing to verify.
      created.markEmailVerified();
      await this.users.save(created, tx);
      await this.roleAssignments.assignByRoleKey(created.id, created.primaryRole, null, tx);
      await this.externalIdentities.link(created.id, 'GOOGLE', subject, tx);
      await this.outbox.write(
        userRegisteredEvent({ userId: created.id, role: created.primaryRole, locale: created.preferredLanguage }),
        tx as never,
      );
      return created;
    });
  }

  private async refuse(
    input: GoogleSignInInput,
    reason: string,
    userId: string | null = null,
    identifier = 'google',
  ): Promise<never> {
    await this.recordFailure(input, reason, userId, identifier);
    throw IdentityErrors.oauthInvalid();
  }

  private async recordFailure(
    input: GoogleSignInInput,
    reason: string,
    userId: string | null,
    identifier: string,
  ): Promise<void> {
    await this.loginHistory.record({
      userId,
      identifier,
      deviceId: null,
      ip: input.ip ?? null,
      userAgent: input.userAgent ?? null,
      outcome: LoginOutcome.FAILED,
      failureReason: reason,
    });
  }
}
