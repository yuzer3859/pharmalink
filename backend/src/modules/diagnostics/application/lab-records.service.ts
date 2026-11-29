import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../shared/prisma/prisma.service';
import { DOCUMENT_STORAGE_PORT, parseDocumentRef, PREVIEW_URL_TTL_SECONDS, type IDocumentStoragePort } from '../../../shared/storage/document-storage.port';
import type { ILabRecordsPort, LabRecord } from './ports/inbound/lab-records.port';

/** Work 179: a patient's lab results for the health-records timeline (see the port). */
@Injectable()
export class LabRecordsService implements ILabRecordsPort {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(DOCUMENT_STORAGE_PORT) private readonly storage: IDocumentStoragePort,
  ) {}

  async resultsOf(patientUserId: string): Promise<LabRecord[]> {
    const rows = await this.prisma.diagnosticResult.findMany({
      where: { status: 'READY', bookingItem: { booking: { patientUserId } } },
      include: { analytes: true, bookingItem: { include: { booking: true } } },
      orderBy: { issuedAt: 'desc' },
      take: 500,
    });
    return rows.map((r) => {
      const snap = (r.bookingItem.serviceSnapshot ?? {}) as Record<string, unknown>;
      return {
        resultId: r.id,
        bookingId: r.bookingItem.bookingId,
        bookingNumber: r.bookingItem.booking.bookingNumber,
        providerId: r.bookingItem.booking.providerId,
        testName: typeof snap.name === 'string' ? snap.name : '',
        issuedAt: r.issuedAt,
        version: r.version,
        corrected: r.version > 1,
        hasFile: !!r.fileRef,
        analytes: r.analytes.map((a) => ({ name: a.analyteName, value: a.value, unit: a.unit, referenceRange: a.referenceRange, flag: a.flag })),
      };
    });
  }

  async resultFileLink(patientUserId: string, resultId: string, actor: { userId: string; role: 'PATIENT' | 'DOCTOR' }) {
    const result = await this.prisma.diagnosticResult.findFirst({ where: { id: resultId, status: 'READY', bookingItem: { booking: { patientUserId } } } });
    if (!result?.fileRef) return null;
    const ref = parseDocumentRef(result.fileRef);
    const info = ref ? await this.storage.describe(ref) : null;
    if (!ref || !info) return null;
    const signed = await this.storage.signRead(ref, info.contentType, PREVIEW_URL_TTL_SECONDS);
    await this.prisma.resultAccessLog.create({ data: { resultId: result.id, actorUserId: actor.userId, role: actor.role, accessType: 'VIEW', outcome: 'ALLOW' } });
    return { url: signed.url, expiresAt: signed.expiresAt, contentType: info.contentType };
  }
}
