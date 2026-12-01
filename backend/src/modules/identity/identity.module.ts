import { ConfigService } from '@nestjs/config';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { PermissionsGuard } from '../../shared/rbac/permissions.guard';
import { PERMISSION_RESOLVER } from '../../shared/rbac/rbac.types';
import { ApproveVerificationCommand } from './application/commands/approve-verification.command';
import { AssignUserRoleCommand } from './application/commands/assign-user-role.command';
import { PHARMACY_STAFF_READ_PORT, PharmacyStaffService } from './application/services/pharmacy-staff.service';
import { PrismaPharmacyStaffReadAdapter } from './infrastructure/persistence/prisma-pharmacy-staff-read.adapter';
import { PharmacyStaffController } from './interface/controllers/pharmacy-staff.controller';
import { ChangePasswordCommand } from './application/commands/change-password.command';
import { DeactivateAccountCommand } from './application/commands/deactivate-account.command';
import { ExpireVerificationsCommand } from './application/commands/expire-verifications.command';
import { ForgotPasswordCommand } from './application/commands/forgot-password.command';
import { GoogleSignInCommand } from './application/commands/google-sign-in.command';
import { OAUTH_VERIFIER } from './application/ports/oauth-verifier.port';
import { GOOGLE_SIGN_IN_SETTINGS, resolveGoogleSignInSettings } from './domain/google-sign-in-settings';
import { EXTERNAL_IDENTITY_REPOSITORY } from './domain/repositories/external-identity.repository';
import { PrismaExternalIdentityRepository } from './infrastructure/persistence/prisma-external-identity.repository';
import { GoogleOAuthVerifier } from './infrastructure/security/google-oauth.verifier';
import { LoginUserCommand } from './application/commands/login-user.command';
import { LogoutAllCommand, LogoutCommand } from './application/commands/logout.command';
import { ReactivateUserCommand } from './application/commands/reactivate-user.command';
import { RefreshTokenCommand } from './application/commands/refresh-token.command';
import { RejectVerificationCommand } from './application/commands/reject-verification.command';
import { RequestAccountDeletionCommand } from './application/commands/request-account-deletion.command';
import { ResetPasswordCommand } from './application/commands/reset-password.command';
import { RegisterUserCommand } from './application/commands/register-user.command';
import { ResendOtpCommand } from './application/commands/resend-otp.command';
import { RevokeUserRoleCommand } from './application/commands/revoke-user-role.command';
import { SetRolePermissionsCommand } from './application/commands/set-role-permissions.command';
import { SubmitFaydaVerificationCommand } from './application/commands/submit-fayda-verification.command';
import { SubmitVerificationDocumentsCommand } from './application/commands/submit-verification-documents.command';
import { RequestDocumentUploadCommand } from './application/commands/request-document-upload.command';
import { SuspendUserCommand } from './application/commands/suspend-user.command';
import { UpdateProfileCommand } from './application/commands/update-profile.command';
import { VerifyOtpCommand } from './application/commands/verify-otp.command';
import { HASHER } from './application/ports/hasher.port';
import {
  IDENTITY_ADMIN_PORT,
  IdentityAdminPortAdapter,
} from './application/ports/inbound/identity-admin.port';
import { IDENTITY_ANALYTICS_READ_PORT } from './application/ports/inbound/identity-analytics-read.port';
import { IDENTITY_STAFF_READ_PORT } from './application/ports/inbound/identity-staff-read.port';
import { PrismaIdentityStaffReadAdapter } from './infrastructure/persistence/prisma-identity-staff-read.adapter';
import { IDENTITY_ORGANIZATION_READ_PORT } from './application/ports/inbound/identity-organization-read.port';
import { IDENTITY_PHARMACY_ONBOARDING_PORT, IdentityPharmacyOnboardingAdapter } from './application/ports/inbound/identity-pharmacy-onboarding.port';
import { IDENTITY_FACILITY_ONBOARDING_PORT, IdentityFacilityOnboardingAdapter } from './application/ports/inbound/identity-facility-onboarding.port';
import { IDENTITY_DRIVER_ONBOARDING_PORT, IdentityDriverOnboardingAdapter } from './application/ports/inbound/identity-driver-onboarding.port';
import { IDENTITY_DOCTOR_ONBOARDING_PORT, IdentityDoctorOnboardingAdapter } from './application/ports/inbound/identity-doctor-onboarding.port';
import { MakeDriverCommand } from './application/commands/make-driver.command';
import { MakeDoctorCommand } from './application/commands/make-doctor.command';
import { PrismaIdentityOrganizationReadAdapter } from './infrastructure/persistence/prisma-identity-organization-read.adapter';
import { IDENTITY_CONTACT_READ_PORT } from './application/ports/inbound/identity-contact-read.port';
import { IDENTITY_LANGUAGE_READ_PORT } from './application/ports/inbound/identity-language-read.port';
import { NOTIFICATION_PORT } from './application/ports/notification.port';
import { PERM_VERSION_STORE } from './application/ports/perm-version.port';
import { PERMISSION_CACHE_INVALIDATOR } from './application/ports/permission-cache.port';
import { TOKEN_SERVICE } from './application/ports/token.service';
import { UNIT_OF_WORK } from './application/ports/unit-of-work.port';
import { GetCurrentUserQuery } from './application/queries/get-current-user.query';
import { GetLoginHistoryQuery } from './application/queries/get-login-history.query';
import { ListDevicesQuery } from './application/queries/list-devices.query';
import { ListPermissionsQuery } from './application/queries/list-permissions.query';
import { ListRolesQuery } from './application/queries/list-roles.query';
import { ListSessionsQuery } from './application/queries/list-sessions.query';
import { ListUserRolesQuery } from './application/queries/list-user-roles.query';
import { ListVerificationQueueQuery } from './application/queries/list-verification-queue.query';
import { GetVerificationStatusQuery } from './application/queries/get-verification-status.query';
import { RevokeDeviceCommand } from './application/commands/revoke-device.command';
import { RevokeSessionCommand } from './application/commands/revoke-session.command';
import { AuthSessionIssuerService } from './application/services/auth-session-issuer.service';
import { PermissionChangeService } from './application/services/permission-change.service';
import {
  DEVICE_REPOSITORY,
  LOGIN_HISTORY_REPOSITORY,
  REFRESH_TOKEN_REPOSITORY,
  SESSION_REPOSITORY,
} from './domain/repositories/auth.repositories';
import { USER_REPOSITORY } from './domain/repositories/user.repository';
import { RBAC_REPOSITORY } from './domain/repositories/rbac.repository';
import {
  CONSENT_REPOSITORY,
  VERIFICATION_REPOSITORY,
} from './domain/repositories/verification.repository';
import { ROLE_ASSIGNMENT_REPOSITORY } from './domain/repositories/role-assignment.repository';
import { PLATFORM_BOOTSTRAP_REPOSITORY } from './domain/repositories/platform-bootstrap.repository';
import { ORGANIZATION_REPOSITORY } from './domain/repositories/organization.repository';
import { PrismaPlatformBootstrapRepository } from './infrastructure/persistence/prisma-platform-bootstrap.repository';
import { PrismaOrganizationRepository } from './infrastructure/persistence/prisma-organization.repository';
import { BootstrapSuperAdminCommand } from './application/commands/bootstrap-super-admin.command';
import { ApplyPharmacyOrganizationCommand } from './application/commands/apply-pharmacy-organization.command';
import { ApplyFacilityOrganizationCommand } from './application/commands/apply-facility-organization.command';
import { OrganizationsController } from './interface/controllers/organizations.controller';
import { ADMIN_MFA_REPOSITORY } from './domain/repositories/admin-mfa.repository';
import { PrismaAdminMfaRepository } from './infrastructure/persistence/prisma-admin-mfa.repository';
import { MFA_SECRET_CIPHER } from './application/ports/mfa-secret-cipher.port';
import { AesGcmMfaSecretCipher } from './infrastructure/security/aes-gcm-mfa-secret.cipher';
import { AdminMfaPolicy } from './application/services/admin-mfa-policy.service';
import { AdminMfaChallengeService } from './application/services/admin-mfa-challenge.service';
import { AdminMfaAuditor } from './application/services/admin-mfa-auditor.service';
import { StartMfaEnrollmentCommand } from './application/commands/start-mfa-enrollment.command';
import { ConfirmMfaEnrollmentCommand } from './application/commands/confirm-mfa-enrollment.command';
import { VerifyMfaChallengeCommand } from './application/commands/verify-mfa-challenge.command';
import { RedeemMfaRecoveryCodeCommand } from './application/commands/redeem-mfa-recovery-code.command';
import { RotateMfaRecoveryCodesCommand } from './application/commands/rotate-mfa-recovery-codes.command';
import { GetMfaStatusQuery } from './application/queries/get-mfa-status.query';
import { AuthMfaController } from './interface/controllers/auth-mfa.controller';
import { IdentityNotificationAdapter } from './infrastructure/messaging/identity-notification.adapter';
import { otpProviders } from './infrastructure/otp/otp.providers';
import {
  PrismaDeviceRepository,
  PrismaLoginHistoryRepository,
  PrismaRefreshTokenRepository,
  PrismaSessionRepository,
} from './infrastructure/persistence/prisma-auth.repositories';
import { PrismaUnitOfWork } from './infrastructure/persistence/prisma-unit-of-work';
import { PrismaUserRepository } from './infrastructure/persistence/prisma-user.repository';
import { PrismaIdentityAnalyticsReadAdapter } from './infrastructure/persistence/prisma-identity-analytics-read.adapter';
import { PrismaIdentityContactReadAdapter } from './infrastructure/persistence/prisma-identity-contact-read.adapter';
import { PrismaIdentityLanguageReadAdapter } from './infrastructure/persistence/prisma-identity-language-read.adapter';
import { PrismaRbacRepository } from './infrastructure/persistence/prisma-rbac.repository';
import { PrismaRoleAssignmentRepository } from './infrastructure/persistence/prisma-role-assignment.repository';
import {
  PrismaConsentRepository,
  PrismaVerificationRepository,
} from './infrastructure/persistence/prisma-verification.repository';
import { LicenseExpiryJob } from './infrastructure/jobs/license-expiry.job';
import { identityVerificationProviders } from './infrastructure/verification/identity-verification.providers';
import { PermissionCacheAdapter } from './infrastructure/rbac/permission-cache.adapter';
import { PrismaPermissionResolver } from './infrastructure/rbac/prisma-permission-resolver';
import { CachedPermVersionStore } from './infrastructure/security/cached-perm-version.store';
import { JwtTokenService } from './infrastructure/security/jwt-token.service';
import { ScryptHasher } from './infrastructure/security/scrypt-hasher';
import { AdminRbacController } from './interface/controllers/admin-rbac.controller';
import { AdminVerificationController } from './interface/controllers/admin-verification.controller';
import { VerificationController } from './interface/controllers/verification.controller';
import { AdminUsersController } from './interface/controllers/admin-users.controller';
import { AuthController } from './interface/controllers/auth.controller';
import { UsersController } from './interface/controllers/users.controller';
import { UserRegisteredHandler } from './interface/events/user-registered.handler';
import { JwtAuthGuard } from './interface/guards/jwt-auth.guard';
import { ImpersonationService } from './application/services/impersonation.service';
import { IDENTITY_IMPERSONATION_PORT } from './application/ports/inbound/identity-impersonation.port';

/**
 * Identity module composition root (module-01 §12). Wires every port to its Phase-0-slice
 * adapter (Prisma persistence, dependency-free scrypt/JWT security, Redis or in-memory OTP by
 * `OTP_STORE`, OTP and security e-mail through the shared Resend transport). Registers JwtAuthGuard + the shared PermissionsGuard
 * globally — Phase 0 deliberately left this activation to Module 01 (see RbacModule).
 */
@Module({
  controllers: [
    AuthController,
    AuthMfaController,
    UsersController,
    AdminRbacController,
    AdminUsersController,
    VerificationController,
    AdminVerificationController,
    OrganizationsController,
    // Work 113: a pharmacy's staff (module-04 §9.2).
    PharmacyStaffController,
  ],
  providers: [
    // Repositories
    { provide: USER_REPOSITORY, useClass: PrismaUserRepository },
    { provide: REFRESH_TOKEN_REPOSITORY, useClass: PrismaRefreshTokenRepository },
    { provide: SESSION_REPOSITORY, useClass: PrismaSessionRepository },
    { provide: DEVICE_REPOSITORY, useClass: PrismaDeviceRepository },
    { provide: LOGIN_HISTORY_REPOSITORY, useClass: PrismaLoginHistoryRepository },
    { provide: ROLE_ASSIGNMENT_REPOSITORY, useClass: PrismaRoleAssignmentRepository },
    // Work 65: one-time first-Super-Admin bootstrap and pharmacy organisation applications.
    { provide: PLATFORM_BOOTSTRAP_REPOSITORY, useClass: PrismaPlatformBootstrapRepository },
    { provide: ORGANIZATION_REPOSITORY, useClass: PrismaOrganizationRepository },
    // Work 66: mandatory administrator MFA (authenticator-app TOTP).
    { provide: ADMIN_MFA_REPOSITORY, useClass: PrismaAdminMfaRepository },
    { provide: RBAC_REPOSITORY, useClass: PrismaRbacRepository },
    { provide: PHARMACY_STAFF_READ_PORT, useClass: PrismaPharmacyStaffReadAdapter },
    { provide: VERIFICATION_REPOSITORY, useClass: PrismaVerificationRepository },
    { provide: CONSENT_REPOSITORY, useClass: PrismaConsentRepository },
    { provide: UNIT_OF_WORK, useClass: PrismaUnitOfWork },
    // Work 195: Google accounts linked for "Continue with Google".
    { provide: EXTERNAL_IDENTITY_REPOSITORY, useClass: PrismaExternalIdentityRepository },

    // Security / infra adapters
    { provide: HASHER, useClass: ScryptHasher },
    // Work 195: GOOGLE_CLIENT_ID turns "Continue with Google" on; ID tokens are checked against
    // Google's published signing keys.
    {
      provide: GOOGLE_SIGN_IN_SETTINGS,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => resolveGoogleSignInSettings((key) => config.get(key)),
    },
    { provide: OAUTH_VERIFIER, useFactory: () => new GoogleOAuthVerifier() },
    { provide: TOKEN_SERVICE, useClass: JwtTokenService },
    // AES-256-GCM under ADMIN_MFA_ENCRYPTION_KEY (Work 66). Unconfigured outside production means
    // administrator MFA fails closed, never that it is skipped.
    { provide: MFA_SECRET_CIPHER, useClass: AesGcmMfaSecretCipher },
    // Work 62: OTP and security e-mail through the shared EMAIL_TRANSPORT (Resend), sent
    // synchronously; SMS is never deliverable until a gateway is approved. No log-only fallback.
    { provide: NOTIFICATION_PORT, useClass: IdentityNotificationAdapter },
    { provide: PERMISSION_RESOLVER, useClass: PrismaPermissionResolver },
    { provide: PERMISSION_CACHE_INVALIDATOR, useClass: PermissionCacheAdapter },
    { provide: PERM_VERSION_STORE, useClass: CachedPermVersionStore },
    // The IDENTITY_VERIFICATION_PROVIDER token is bound at startup from the env var of the same name (ADR-027):
    // `mock` outside production only, `fayda` only once a real adapter is bound to
    // FAYDA_VERIFICATION_PROVIDER. No fallback between them.
    ...identityVerificationProviders,
    // OTP_SERVICE is bound at startup from OTP_STORE (Work 60): RedisOtpService in production and
    // whenever OTP_STORE=redis; InMemoryOtpService only outside production. No fallback between them.
    ...otpProviders,

    // Application services / use cases
    AdminMfaPolicy,
    AdminMfaAuditor,
    AdminMfaChallengeService,
    AuthSessionIssuerService,
    RegisterUserCommand,
    VerifyOtpCommand,
    ResendOtpCommand,
    BootstrapSuperAdminCommand,
    ApplyPharmacyOrganizationCommand,
    ApplyFacilityOrganizationCommand,
    LoginUserCommand,
    GoogleSignInCommand,
    RefreshTokenCommand,
    LogoutCommand,
    LogoutAllCommand,
    GetCurrentUserQuery,
    ListSessionsQuery,
    RevokeSessionCommand,
    ListDevicesQuery,
    RevokeDeviceCommand,
    GetLoginHistoryQuery,

    // Administrator MFA (Work 66)
    StartMfaEnrollmentCommand,
    ConfirmMfaEnrollmentCommand,
    VerifyMfaChallengeCommand,
    RedeemMfaRecoveryCodeCommand,
    RotateMfaRecoveryCodesCommand,
    GetMfaStatusQuery,

    // Profile & lifecycle (§11.5)
    UpdateProfileCommand,
    DeactivateAccountCommand,
    RequestAccountDeletionCommand,

    // Account recovery (§11.3)
    ForgotPasswordCommand,
    ResetPasswordCommand,
    ChangePasswordCommand,

    // RBAC administration (§11.7)
    PermissionChangeService,
    ListRolesQuery,
    ListPermissionsQuery,
    ListUserRolesQuery,
    SetRolePermissionsCommand,
    AssignUserRoleCommand,
    PharmacyStaffService,
    RevokeUserRoleCommand,
    SuspendUserCommand,
    ReactivateUserCommand,

    // Verification / Fayda (§9, §11.6, §11.7)
    SubmitFaydaVerificationCommand,
    SubmitVerificationDocumentsCommand,
    // Work 89 — signed upload links for verification documents.
    RequestDocumentUploadCommand,
    GetVerificationStatusQuery,
    ListVerificationQueueQuery,
    ApproveVerificationCommand,
    RejectVerificationCommand,
    ExpireVerificationsCommand,
    LicenseExpiryJob,

    // Inbound contract for Module 16's verification administration (ADR-002). A facade over the
    // commands above; nothing decides outside the aggregate.
    { provide: IDENTITY_ADMIN_PORT, useClass: IdentityAdminPortAdapter },
    // Work 85 — support impersonation: the service (also used by JwtAuthGuard) and its inbound port.
    ImpersonationService,
    { provide: IDENTITY_IMPERSONATION_PORT, useExisting: ImpersonationService },
    // Inbound read contract for Module 16's operational dashboard (module-16 Work 08): account
    // counts by status and primary role, aggregated in PostgreSQL. No row crosses it.
    { provide: IDENTITY_ANALYTICS_READ_PORT, useClass: PrismaIdentityAnalyticsReadAdapter },
    // Work 88 — who holds a platform role, for Module 16's admin activity monitoring.
    { provide: IDENTITY_STAFF_READ_PORT, useClass: PrismaIdentityStaffReadAdapter },
    // Work 153 — an organisation's registration, owner and people, for the Super Admin's record.
    { provide: IDENTITY_ORGANIZATION_READ_PORT, useClass: PrismaIdentityOrganizationReadAdapter },
    // Work 154 — an administrator registers a pharmacy on an owner's behalf, through the owner's own commands.
    { provide: IDENTITY_PHARMACY_ONBOARDING_PORT, useClass: IdentityPharmacyOnboardingAdapter },
    { provide: IDENTITY_FACILITY_ONBOARDING_PORT, useClass: IdentityFacilityOnboardingAdapter },
    // Work 156 — an administrator registers a driver.
    MakeDriverCommand,
    MakeDoctorCommand,
    { provide: IDENTITY_DRIVER_ONBOARDING_PORT, useClass: IdentityDriverOnboardingAdapter },
    { provide: IDENTITY_DOCTOR_ONBOARDING_PORT, useClass: IdentityDoctorOnboardingAdapter },
    // Inbound read contract for Module 13's notification rendering (module-13 Work 01): one
    // user's `preferredLanguage`, nothing else.
    { provide: IDENTITY_LANGUAGE_READ_PORT, useClass: PrismaIdentityLanguageReadAdapter },
    // Inbound read contract for Module 13's SMS channel (module-13 Work 15): one user's verified,
    // normalized phone, or why there is none.
    { provide: IDENTITY_CONTACT_READ_PORT, useClass: PrismaIdentityContactReadAdapter },

    // Event handlers
    UserRegisteredHandler,

    // Global guards (order matters: JwtAuthGuard populates req.user before PermissionsGuard runs)
    JwtAuthGuard,
    { provide: APP_GUARD, useExisting: JwtAuthGuard },
    { provide: APP_GUARD, useExisting: PermissionsGuard },
  ],
  /**
   * The two contracts a **non-HTTP entry point** needs in order to authenticate the same way a
   * route does (module-01 §8, §12).
   *
   * Nothing was exported before this because nothing needed to be: every entry point in the
   * platform was an HTTP route, and the global `JwtAuthGuard` authenticated all of them without
   * any feature module seeing a token. A WebSocket handshake is the first entry point that is not
   * a request — it carries its bearer token in `handshake.auth` and reaches no guard — so Module
   * 08's tracking gateway has to run those checks itself.
   *
   * Exported rather than reimplemented, and this is the point: the alternative is a second
   * verifier somewhere else, and two places that decide whether a token is valid will eventually
   * disagree about it. `PERM_VERSION_STORE` travels with `TOKEN_SERVICE` because verifying the
   * signature alone is not authentication here — an access token carries a snapshot of its
   * holder's permissions, and without the version comparison a revoked role stays effective until
   * the token expires. On a long-lived socket that is far worse than on a request.
   *
   * Deliberately narrow. No repository, no command, no user data: a consumer can check a token and
   * nothing else.
   *
   * `IDENTITY_ADMIN_PORT` is the second export, added for Module 16's verification queue. It is a
   * contract rather than a repository: the consumer can list and read verification requests as
   * projections (never the Fayda identifier) and can ask this module to approve or reject one —
   * which runs the same commands, the same aggregate rule and the same events as Module 01's own
   * admin controller. `verification_requests` and `users` stay writable from here alone.
   *
   * `IDENTITY_ANALYTICS_READ_PORT` is the third: counts only, for the operational dashboard.
   *
   * `IDENTITY_LANGUAGE_READ_PORT` is the fourth: one user's preferred language, so Module 13 can
   * render a notification in it without keeping a copy of the preference.
   *
   * `IDENTITY_CONTACT_READ_PORT` is the fifth: one user's verified phone, for Module 13 to send an
   * SMS to — used transiently, never stored.
   */
  exports: [
    TOKEN_SERVICE,
    PERM_VERSION_STORE,
    IDENTITY_ADMIN_PORT,
    // Work 85.
    IDENTITY_IMPERSONATION_PORT,
    IDENTITY_ANALYTICS_READ_PORT,
    // Work 88.
    IDENTITY_STAFF_READ_PORT,
    // Work 153.
    IDENTITY_ORGANIZATION_READ_PORT,
    // Work 154.
    IDENTITY_PHARMACY_ONBOARDING_PORT,
    IDENTITY_FACILITY_ONBOARDING_PORT,
    // Work 156.
    IDENTITY_DRIVER_ONBOARDING_PORT,
    IDENTITY_DOCTOR_ONBOARDING_PORT,
    IDENTITY_LANGUAGE_READ_PORT,
    IDENTITY_CONTACT_READ_PORT,
  ],
})
export class IdentityModule {}
