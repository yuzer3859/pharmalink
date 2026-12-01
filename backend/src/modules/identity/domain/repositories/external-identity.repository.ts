export const EXTERNAL_IDENTITY_REPOSITORY = Symbol('EXTERNAL_IDENTITY_REPOSITORY');

export type ExternalIdentityProvider = 'GOOGLE';

/**
 * Work 195: sign-in identities from outside providers, linked to accounts. An account has at most
 * one per provider, and a provider account belongs to at most one PharmaLink account.
 */
export interface IExternalIdentityRepository {
  /** The account linked to this provider account, if any. */
  findUserId(provider: ExternalIdentityProvider, subject: string): Promise<string | null>;
  /** The provider account linked to this user, if any. */
  findSubject(userId: string, provider: ExternalIdentityProvider): Promise<string | null>;
  link(userId: string, provider: ExternalIdentityProvider, subject: string, tx?: unknown): Promise<void>;
}
