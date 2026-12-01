import { ApiException } from '../../../shared/errors/api-exception';
import { ErrorCode } from '../../../shared/errors/error-codes';

/**
 * Identity domain/application errors. These are thrown from the domain and application layers
 * (framework-free apart from the shared ApiException carrier) and translated to the standard
 * error envelope by the global AllExceptionsFilter. Messages are display-safe and deliberately
 * generic where user-enumeration must be avoided (login / password reset).
 */
export const IdentityErrors = {
  duplicateIdentifier: (details?: unknown) =>
    new ApiException(
      ErrorCode.AUTH_DUPLICATE_IDENTIFIER,
      'An account with this phone or email already exists.',
      details,
    ),

  invalidCredentials: () =>
    new ApiException(ErrorCode.AUTH_INVALID_CREDENTIALS, 'Invalid credentials.'),

  /** Work 195: a Google sign-in that can't be accepted (bad token, unconfirmed address, account conflict). */
  oauthInvalid: () =>
    new ApiException(ErrorCode.AUTH_OAUTH_INVALID, 'Google sign-in could not be completed.'),

  /** Work 195: Google sign-in is off on this server, or Google could not be reached. */
  oauthUnavailable: (reason: 'NOT_CONFIGURED' | 'PROVIDER_UNREACHABLE') =>
    new ApiException(
      ErrorCode.DEPENDENCY_UNAVAILABLE,
      reason === 'NOT_CONFIGURED'
        ? 'Google sign-in is not available on this server.'
        : 'Google sign-in is temporarily unavailable. Please try again shortly.',
      { provider: 'GOOGLE', reason },
    ),

  accountSuspended: () =>
    new ApiException(ErrorCode.AUTH_ACCOUNT_SUSPENDED, 'This account is suspended.'),

  accountLocked: () =>
    new ApiException(ErrorCode.AUTH_ACCOUNT_LOCKED, 'This account is temporarily locked.'),

  otpInvalid: () => new ApiException(ErrorCode.AUTH_OTP_INVALID, 'The code is invalid.'),

  otpExpired: () =>
    new ApiException(ErrorCode.AUTH_OTP_EXPIRED, 'The code has expired. Please request a new one.'),

  otpAttemptsExceeded: () =>
    new ApiException(
      ErrorCode.AUTH_OTP_ATTEMPTS_EXCEEDED,
      'Too many incorrect attempts. Please request a new code.',
    ),

  /** A code was issued too recently for this identifier and purpose (module-01 §11.1: 429). */
  otpCooldown: (retryAfterSeconds: number) =>
    new ApiException(
      ErrorCode.RATE_LIMITED,
      'A code was sent recently. Please wait before requesting another.',
      { retryAfterSeconds },
    ),

  /** The OTP store could not answer. Fails closed: nothing is issued and nothing is verified. */
  otpUnavailable: () =>
    new ApiException(
      ErrorCode.DEPENDENCY_UNAVAILABLE,
      'Verification codes are temporarily unavailable. Please try again shortly.',
    ),

  /**
   * A code could not be delivered (Work 62), so the caller is never told one was sent. `SMS` has no
   * provider yet; `EMAIL` without Resend is `NOT_CONFIGURED`; a provider that didn't accept the
   * message is `FAILED`. When a code was already issued, `retryAfterSeconds` is its resend cooldown.
   */
  deliveryUnavailable: (
    channel: 'SMS' | 'EMAIL' | 'PUSH',
    reason: 'NOT_CONFIGURED' | 'FAILED',
    retryAfterSeconds?: number,
  ) =>
    new ApiException(
      ErrorCode.DEPENDENCY_UNAVAILABLE,
      channel === 'SMS'
        ? 'SMS delivery is not available yet, so no code was sent. Use your e-mail address instead.'
        : reason === 'NOT_CONFIGURED'
          ? 'E-mail delivery is not configured, so no code was sent.'
          : 'We could not send the e-mail, so no code was delivered. Please try again shortly.',
      { channel, reason, ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}) },
    ),

  /** Phone-only self-registration while SMS has no provider (Work 62): rejected before any account exists. */
  emailRequiredForRegistration: () =>
    new ApiException(
      ErrorCode.VALIDATION_ERROR,
      'Register with an e-mail address: SMS verification is not available yet.',
      { field: 'email', reason: 'SMS_UNAVAILABLE' },
    ),

  weakPassword: (details?: unknown) =>
    new ApiException(
      ErrorCode.AUTH_WEAK_PASSWORD,
      'Password does not meet the security requirements.',
      details,
    ),

  refreshInvalid: () =>
    new ApiException(ErrorCode.AUTH_REFRESH_INVALID, 'The session token is invalid or expired.'),

  refreshReuseDetected: () =>
    new ApiException(
      ErrorCode.AUTH_REFRESH_REUSE_DETECTED,
      'Session anomaly detected. Please sign in again.',
    ),

  tokenInvalid: () =>
    new ApiException(ErrorCode.AUTH_TOKEN_INVALID, 'The access token is invalid.'),

  /**
   * The holder's permissions changed after this token was minted. TOKEN_EXPIRED (not FORBIDDEN)
   * because the remedy is the one clients already implement for a 401: refresh and retry.
   */
  permissionsChanged: () =>
    new ApiException(
      ErrorCode.TOKEN_EXPIRED,
      'Your access has changed. Please refresh your session.',
    ),

  /** A verification request that is no longer PENDING cannot be re-decided (module-01 §9.4). */
  verificationClosed: (status: string) =>
    new ApiException(
      ErrorCode.BUSINESS_RULE_VIOLATION,
      'This verification request has already been decided.',
      { status },
    ),

  /** Separation of duties: the subject of a verification may never review it (module-01 §9.4). */
  selfReview: () =>
    new ApiException(ErrorCode.FORBIDDEN, 'You cannot review your own verification request.'),

  verificationPending: () =>
    new ApiException(
      ErrorCode.VERIFICATION_PENDING,
      'A verification request of this type is already awaiting review.',
    ),

  /**
   * Pharmacy licence submissions name the organisation they are for (Work 67). The caller's own
   * undeleted PHARMACY organisation only; anyone else's answers as not found, so the endpoint does
   * not reveal which organisation IDs exist.
   */
  licenseOrganizationRequired: () =>
    new ApiException(
      ErrorCode.VALIDATION_ERROR,
      'organizationId is required for a pharmacy licence submission.',
      { field: 'organizationId' },
    ),

  organizationNotFound: () => new ApiException(ErrorCode.NOT_FOUND, 'Organization not found.'),

  notPharmacyOrganization: () =>
    new ApiException(
      ErrorCode.BUSINESS_RULE_VIOLATION,
      'Pharmacy licence documents can only be submitted for a pharmacy organisation.',
      { reason: 'ORGANIZATION_NOT_PHARMACY' },
    ),

  /**
   * A PHARMACY_LICENSE request can't be decided because it is not linked to an undeleted pharmacy
   * organisation owned by the request's subject (Work 67). Nothing is changed.
   */
  licenseOrganizationMismatch: (
    reason: 'ORGANIZATION_MISSING' | 'ORGANIZATION_NOT_FOUND' | 'ORGANIZATION_NOT_PHARMACY' | 'OWNER_MISMATCH',
  ) =>
    new ApiException(
      ErrorCode.BUSINESS_RULE_VIOLATION,
      'This pharmacy licence request is not linked to a pharmacy organisation owned by its applicant.',
      { reason },
    ),

  invalidStatusTransition: (from: string, to: string) =>
    new ApiException(
      ErrorCode.BUSINESS_RULE_VIOLATION,
      `An account with status ${from} cannot be moved to ${to}.`,
      { from, to },
    ),

  // ---- Work 85: support impersonation ----
  impersonationNotAllowed: (reason: string) =>
    new ApiException(ErrorCode.IMPERSONATION_NOT_ALLOWED, 'This account cannot be viewed as its holder.', { reason }),
  impersonationReadOnly: () =>
    new ApiException(ErrorCode.IMPERSONATION_READ_ONLY, 'A support view can only read; it cannot change anything.'),
  impersonationSessionNotFound: () => new ApiException(ErrorCode.NOT_FOUND, 'Impersonation session not found.'),
  impersonationTargetNotFound: () => new ApiException(ErrorCode.NOT_FOUND, 'User not found.'),
  impersonationSessionClosed: (status: string) =>
    new ApiException(ErrorCode.IMPERSONATION_SESSION_CLOSED, 'This support session can no longer be started.', { status }),

  validation: (message: string, details?: unknown) =>
    new ApiException(ErrorCode.VALIDATION_ERROR, message, details),

  /**
   * The caller can't apply for a pharmacy organisation (Work 65). `reason` says which rule failed;
   * none of them reveals anything the caller doesn't already know about their own account.
   */
  pharmacyApplicationNotEligible: (
    reason: 'ACCOUNT_NOT_ACTIVE' | 'EMAIL_NOT_VERIFIED' | 'NOT_A_CUSTOMER',
  ) =>
    new ApiException(
      ErrorCode.FORBIDDEN,
      reason === 'EMAIL_NOT_VERIFIED'
        ? 'Verify your e-mail address before applying for a pharmacy organisation.'
        : reason === 'NOT_A_CUSTOMER'
          ? 'Only customer accounts can apply for a pharmacy organisation.'
          : 'Only an active account can apply for a pharmacy organisation.',
      { reason },
    ),

  /** The same idempotency key was already used by this owner for a different application. */
  applicationKeyConflict: () =>
    new ApiException(
      ErrorCode.IDEMPOTENCY_CONFLICT,
      'This idempotency key was already used for a different application.',
      { field: 'idempotencyKey' },
    ),

  /**
   * A role the operation depends on is missing or mis-scoped: the RBAC seed has not been applied or
   * was changed. Fails closed (Work 65): nothing is created without the intended role.
   */
  roleCatalogMissing: (roleKey: string) =>
    new ApiException(ErrorCode.INTERNAL_ERROR, 'The role catalogue is not configured correctly.', { roleKey }),

  /**
   * A platform administrator's session has no MFA assurance (Work 66): a pre-MFA or password-only
   * access token, or a refresh token from such a session. The remedy is to sign in again and
   * complete authenticator verification.
   */
  mfaRequired: () =>
    new ApiException(
      ErrorCode.AUTH_MFA_REQUIRED,
      'Administrator accounts must sign in again and complete authenticator verification.',
    ),

  /** Unknown, expired, consumed, wrong-step or exhausted MFA challenge. Deliberately undifferentiated. */
  mfaChallengeInvalid: () =>
    new ApiException(
      ErrorCode.AUTH_MFA_CHALLENGE_INVALID,
      'This sign-in step has expired or is no longer valid. Please sign in again.',
    ),

  mfaCodeInvalid: () =>
    new ApiException(ErrorCode.AUTH_MFA_CODE_INVALID, 'The code is invalid.'),

  /** ADMIN_MFA_ENCRYPTION_KEY isn't configured (outside production only): MFA fails closed. */
  mfaUnavailable: () =>
    new ApiException(
      ErrorCode.DEPENDENCY_UNAVAILABLE,
      'Administrator sign-in is not available: multi-factor authentication is not configured.',
    ),
};
