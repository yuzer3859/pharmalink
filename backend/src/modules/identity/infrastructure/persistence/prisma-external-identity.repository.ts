import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../shared/prisma/prisma.service';
import {
  ExternalIdentityProvider,
  IExternalIdentityRepository,
} from '../../domain/repositories/external-identity.repository';

type Client = PrismaService | Prisma.TransactionClient;

/** Work 195: `user_external_identities`. */
@Injectable()
export class PrismaExternalIdentityRepository implements IExternalIdentityRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findUserId(provider: ExternalIdentityProvider, subject: string): Promise<string | null> {
    const row = await this.prisma.userExternalIdentity.findUnique({
      where: { provider_subject: { provider, subject } },
      select: { userId: true },
    });
    return row?.userId ?? null;
  }

  async findSubject(userId: string, provider: ExternalIdentityProvider): Promise<string | null> {
    const row = await this.prisma.userExternalIdentity.findUnique({
      where: { userId_provider: { userId, provider } },
      select: { subject: true },
    });
    return row?.subject ?? null;
  }

  async link(userId: string, provider: ExternalIdentityProvider, subject: string, tx?: unknown): Promise<void> {
    const client = (tx as Client) ?? this.prisma;
    await client.userExternalIdentity.create({ data: { userId, provider, subject } });
  }
}
