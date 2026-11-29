import { randomUUID } from 'crypto';
import { Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../../../shared/audit/audit.service';
import { ApiException } from '../../../shared/errors/api-exception';
import { ErrorCode } from '../../../shared/errors/error-codes';
import { PrismaService } from '../../../shared/prisma/prisma.service';
import {
  ALLOWED_DOCUMENT_CONTENT_TYPES,
  DOCUMENT_STORAGE_PORT,
  documentRef,
  MAX_DOCUMENT_BYTES,
  parseDocumentRef,
  PREVIEW_URL_TTL_SECONDS,
  UPLOAD_URL_TTL_SECONDS,
  type IDocumentStoragePort,
} from '../../../shared/storage/document-storage.port';
import { DOCTOR_CONSULTATION_PORT, type IDoctorConsultationPort } from '../../doctors/application/ports/inbound/doctor-consultation.port';
import { LAB_RECORDS_PORT, type ILabRecordsPort } from '../../diagnostics/application/ports/inbound/lab-records.port';
import {
  IDENTITY_ORGANIZATION_READ_PORT,
  type IIdentityOrganizationReadPort,
} from '../../identity/application/ports/inbound/identity-organization-read.port';

export const RECORD_TYPES = ['APPOINTMENT', 'CONSULT_NOTE', 'E_PRESCRIPTION', 'DIAGNOSTIC_RESULT', 'UPLOADED_DOC'] as const;
export type RecordKind = (typeof RECORD_TYPES)[number];

const DAY = 24 * 60 * 60 * 1000;
const NAMESPACE = 'health-record';
const MAX_CONSENT_DAYS = 90;
const MAX_OPEN_DATA_REQUESTS = 1;

export interface TimelineItem {
  /** `<kind>:<sourceId>`, e.g. `lab-result:…`, used to open a file. */
  recordId: string;
  type: RecordKind;
  occurredAt: Date | null;
  title: string;
  summary: string | null;
  hasFile: boolean;
  details: Record<string, unknown>;
}

/**
 * Work 179: the health-records vault (module-12 §3.3, §8, BRULE-37/39/40).
 *
 * The timeline is an aggregation, composed when read from the modules that own each artifact —
 * appointments (Module 10), consultation summaries and e-prescriptions (this module), lab results
 * (Module 11) — plus the patient's own uploaded documents, which are the only records stored here
 * (`health_records`, files under `doc:health-record/<patientUserId>/…`). Nothing is copied, so
 * nothing goes out of date.
 *
 * A patient gives a doctor time-boxed access (1–90 days) to chosen record types, and can revoke
 * it. A doctor reads a patient's records only with an active consent, filtered to its types;
 * every doctor read, allowed or refused, is written to `health_record_access_log`, which the
 * patient can see. Files open through 5-minute links, logged. Consultation summaries show the
 * diagnosis and advice, never the doctor's private notes. A patient may ask for an export or a
 * deletion of their records; the request is kept for the team (retention rules apply, BRULE-41).
 */
@Injectable()
export class HealthRecordsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(DOCTOR_CONSULTATION_PORT) private readonly doctors: IDoctorConsultationPort,
    @Inject(LAB_RECORDS_PORT) private readonly labs: ILabRecordsPort,
    @Inject(IDENTITY_ORGANIZATION_READ_PORT) private readonly accounts: IIdentityOrganizationReadPort,
    @Inject(DOCUMENT_STORAGE_PORT) private readonly storage: IDocumentStoragePort,
    private readonly audit: AuditService,
  ) {}

  // --- The patient ----------------------------------------------------------------------------

  timeline(patientUserId: string, type?: RecordKind) {
    return this.compose(patientUserId, type ? [type] : [...RECORD_TYPES]);
  }

  async requestUpload(patientUserId: string, contentType: string, bytes: number) {
    if (!(ALLOWED_DOCUMENT_CONTENT_TYPES as readonly string[]).includes(contentType)) throw ApiException.validation(`A document must be one of ${ALLOWED_DOCUMENT_CONTENT_TYPES.join(', ')}.`, { field: 'contentType' });
    if (!Number.isInteger(bytes) || bytes < 1 || bytes > MAX_DOCUMENT_BYTES) throw ApiException.validation('A document must be up to 10 MB.', { field: 'bytes' });
    if (!this.storage.available) throw new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, 'File uploads are not available.');
    const storageRef = documentRef(NAMESPACE, patientUserId, randomUUID());
    const upload = await this.storage.signUpload(parseDocumentRef(storageRef)!, contentType, bytes, UPLOAD_URL_TTL_SECONDS);
    return { storageRef, upload };
  }

  async addDocument(patientUserId: string, input: { storageRef: string; title: string; summary?: string; occurredOn?: Date }) {
    const ref = parseDocumentRef(input.storageRef);
    if (!ref || ref.namespace !== NAMESPACE || ref.ownerId !== patientUserId) throw ApiException.validation('The document must be one of your uploads.', { field: 'storageRef' });
    if (!(await this.storage.describe(ref))) throw new ApiException(ErrorCode.DOCUMENT_NOT_STORED, 'The document has not been uploaded yet.');
    if (await this.prisma.healthRecord.findFirst({ where: { artifactRef: input.storageRef } })) throw ApiException.conflict('This document is already in your records.');
    const row = await this.prisma.healthRecord.create({
      data: {
        ownerUserId: patientUserId,
        recordType: 'UPLOADED_DOC',
        sourceModule: 'records',
        sourceId: ref.objectId,
        title: input.title.trim(),
        summary: input.summary?.trim() || null,
        occurredAt: input.occurredOn ?? new Date(),
        artifactRef: input.storageRef,
      },
    });
    await this.audit.record({ actorUserId: patientUserId, action: 'HEALTH_RECORD_UPLOADED', resourceType: 'HealthRecord', resourceId: row.id });
    return this.uploadItem(row);
  }

  /** Removes an uploaded document from the records (kept, tombstoned, for retention rules). */
  async removeDocument(patientUserId: string, recordId: string) {
    const removed = await this.prisma.healthRecord.updateMany({ where: { id: recordId, ownerUserId: patientUserId, recordType: 'UPLOADED_DOC', deletedAt: null }, data: { deletedAt: new Date() } });
    if (removed.count !== 1) throw ApiException.notFound('Record not found.');
    await this.audit.record({ actorUserId: patientUserId, action: 'HEALTH_RECORD_REMOVED', resourceType: 'HealthRecord', resourceId: recordId });
    return { removed: true };
  }

  fileLink(patientUserId: string, recordId: string, ip: string | null) {
    return this.link(patientUserId, recordId, { userId: patientUserId, role: 'PATIENT', consentId: null }, ip);
  }

  // --- Consent --------------------------------------------------------------------------------

  async grant(patientUserId: string, input: { doctorId: string; recordTypes: RecordKind[]; days: number }) {
    const doctor = await this.doctors.doctorById(input.doctorId);
    if (!doctor || !doctor.verified) throw new ApiException(ErrorCode.DOCTOR_NOT_FOUND, 'Doctor not found.');
    if (doctor.userId === patientUserId) throw ApiException.validation('You cannot share records with yourself.', { field: 'doctorId' });
    const types = [...new Set(input.recordTypes)].filter((t) => (RECORD_TYPES as readonly string[]).includes(t));
    if (types.length === 0) throw ApiException.validation('Choose what the doctor may see.', { field: 'recordTypes' });
    if (!Number.isInteger(input.days) || input.days < 1 || input.days > MAX_CONSENT_DAYS) throw ApiException.validation(`Share for 1 to ${MAX_CONSENT_DAYS} days.`, { field: 'days' });
    const now = new Date();
    const consent = await this.prisma.$transaction(async (tx) => {
      // One active grant per doctor: a new one replaces the old.
      await tx.recordConsent.updateMany({ where: { ownerUserId: patientUserId, granteeUserId: doctor.userId, status: 'ACTIVE' }, data: { status: 'REVOKED', revokedAt: now } });
      const created = await tx.recordConsent.create({ data: { ownerUserId: patientUserId, granteeUserId: doctor.userId, scope: { recordTypes: types, doctorId: doctor.doctorId }, validFrom: now, validUntil: new Date(now.getTime() + input.days * DAY) } });
      await this.audit.record({ actorUserId: patientUserId, action: 'RECORD_CONSENT_GRANTED', resourceType: 'RecordConsent', resourceId: created.id, context: { doctorId: doctor.doctorId, recordTypes: types, days: input.days } }, tx);
      return created;
    });
    return this.consentView(consent, doctor.fullName);
  }

  async consents(patientUserId: string) {
    const rows = await this.prisma.recordConsent.findMany({ where: { ownerUserId: patientUserId }, orderBy: { grantedAt: 'desc' }, take: 100 });
    return Promise.all(rows.map(async (c) => this.consentView(c, (await this.doctors.doctorById(this.scopeOf(c).doctorId))?.fullName ?? '')));
  }

  async revoke(patientUserId: string, consentId: string) {
    const revoked = await this.prisma.recordConsent.updateMany({ where: { id: consentId, ownerUserId: patientUserId, status: 'ACTIVE' }, data: { status: 'REVOKED', revokedAt: new Date() } });
    if (revoked.count !== 1) throw ApiException.notFound('Active sharing not found.');
    await this.audit.record({ actorUserId: patientUserId, action: 'RECORD_CONSENT_REVOKED', resourceType: 'RecordConsent', resourceId: consentId });
    return { revoked: true };
  }

  /** Who looked at my records, and when. */
  async accessLog(patientUserId: string) {
    const consents = await this.prisma.recordConsent.findMany({ where: { ownerUserId: patientUserId }, select: { id: true, scope: true } });
    const rows = await this.prisma.recordAccessLog.findMany({ where: { OR: [{ consentId: { in: consents.map((c) => c.id) } }, { sourceRef: { startsWith: `patient:${patientUserId}` } }], actorRole: 'DOCTOR' }, orderBy: { createdAt: 'desc' }, take: 200 });
    const names = new Map<string, string>();
    for (const userId of new Set(rows.map((r) => r.actorUserId))) names.set(userId, (await this.doctors.doctorOfUser(userId))?.fullName ?? '');
    return rows.map((r) => ({ at: r.createdAt, doctorName: names.get(r.actorUserId) ?? '', accessType: r.accessType, outcome: r.outcome }));
  }

  async dataRequest(patientUserId: string, input: { type: 'EXPORT' | 'DELETE'; note?: string }) {
    const open = await this.prisma.dataRightsRequest.count({ where: { ownerUserId: patientUserId, type: input.type, status: { in: ['PENDING', 'IN_PROGRESS'] } } });
    if (open >= MAX_OPEN_DATA_REQUESTS) throw ApiException.conflict('You already have a request of this kind in progress.');
    const row = await this.prisma.dataRightsRequest.create({ data: { ownerUserId: patientUserId, type: input.type, scope: { note: input.note?.trim() || null, area: 'health-records' } } });
    await this.audit.record({ actorUserId: patientUserId, action: `HEALTH_DATA_${input.type}_REQUESTED`, resourceType: 'DataRightsRequest', resourceId: row.id });
    return { requestId: row.id, type: row.type, status: row.status, createdAt: row.createdAt };
  }

  async dataRequests(patientUserId: string) {
    const rows = await this.prisma.dataRightsRequest.findMany({ where: { ownerUserId: patientUserId }, orderBy: { createdAt: 'desc' }, take: 50 });
    return rows.map((r) => ({ requestId: r.id, type: r.type, status: r.status, createdAt: r.createdAt, completedAt: r.completedAt }));
  }

  // --- The doctor -----------------------------------------------------------------------------

  /** Patients who share their records with me now. */
  async sharedWithMe(doctorUserId: string) {
    const rows = await this.prisma.recordConsent.findMany({ where: { granteeUserId: doctorUserId, status: 'ACTIVE', validUntil: { gt: new Date() } }, orderBy: { grantedAt: 'desc' }, take: 200 });
    const people = await this.accounts.accountsById([...new Set(rows.map((r) => r.ownerUserId))]);
    return rows.map((c) => {
      const p = people.find((x) => x.userId === c.ownerUserId);
      return { consentId: c.id, patient: { userId: c.ownerUserId, email: p?.email ?? null, phone: p?.phone ?? null }, recordTypes: this.scopeOf(c).recordTypes, validUntil: c.validUntil };
    });
  }

  async doctorTimeline(doctorUserId: string, patientUserId: string, ip: string | null) {
    const consent = await this.requireConsent(doctorUserId, patientUserId, 'VIEW', ip);
    return { consentId: consent.id, validUntil: consent.validUntil, recordTypes: this.scopeOf(consent).recordTypes, items: await this.compose(patientUserId, this.scopeOf(consent).recordTypes) };
  }

  async doctorFileLink(doctorUserId: string, patientUserId: string, recordId: string, ip: string | null) {
    const consent = await this.requireConsent(doctorUserId, patientUserId, 'DOWNLOAD', ip, this.kindOf(recordId));
    return this.link(patientUserId, recordId, { userId: doctorUserId, role: 'DOCTOR', consentId: consent.id }, ip);
  }

  // --- Helpers --------------------------------------------------------------------------------

  private async requireConsent(doctorUserId: string, patientUserId: string, accessType: 'VIEW' | 'DOWNLOAD', ip: string | null, kind?: RecordKind | null) {
    const consent = await this.prisma.recordConsent.findFirst({ where: { ownerUserId: patientUserId, granteeUserId: doctorUserId, status: 'ACTIVE', validUntil: { gt: new Date() } } });
    const allowed = !!consent && (!kind || this.scopeOf(consent).recordTypes.includes(kind));
    await this.prisma.recordAccessLog.create({ data: { sourceRef: `patient:${patientUserId}`, actorUserId: doctorUserId, actorRole: 'DOCTOR', accessType, outcome: allowed ? 'ALLOW' : 'DENY', consentId: consent?.id ?? null } });
    if (!consent || !allowed) {
      await this.audit.record({ actorUserId: doctorUserId, action: 'HEALTH_RECORDS_DENIED', resourceType: 'User', resourceId: patientUserId, context: { accessType }, ip });
      throw new ApiException(ErrorCode.RECORD_CONSENT_REQUIRED, 'The patient has not shared these records with you.');
    }
    await this.audit.record({ actorUserId: doctorUserId, action: 'HEALTH_RECORDS_READ', resourceType: 'User', resourceId: patientUserId, context: { accessType, consentId: consent.id }, ip });
    return consent;
  }

  private async link(patientUserId: string, recordId: string, actor: { userId: string; role: 'PATIENT' | 'DOCTOR'; consentId: string | null }, ip: string | null) {
    const [kind, sourceId] = recordId.split(':');
    let signed: { url: string; expiresAt: Date; contentType: string } | null = null;
    let healthRecordId: string | null = null;
    if (kind === 'upload') {
      const row = await this.prisma.healthRecord.findFirst({ where: { id: sourceId, ownerUserId: patientUserId, recordType: 'UPLOADED_DOC', deletedAt: null } });
      const ref = row?.artifactRef ? parseDocumentRef(row.artifactRef) : null;
      const info = ref ? await this.storage.describe(ref) : null;
      if (row && ref && info) {
        const s = await this.storage.signRead(ref, info.contentType, PREVIEW_URL_TTL_SECONDS);
        signed = { url: s.url, expiresAt: s.expiresAt, contentType: info.contentType };
        healthRecordId = row.id;
      }
    } else if (kind === 'lab-result' && sourceId) {
      signed = await this.labs.resultFileLink(patientUserId, sourceId, { userId: actor.userId, role: actor.role });
    }
    if (!signed) throw ApiException.notFound('File not found.');
    await this.prisma.recordAccessLog.create({ data: { healthRecordId, sourceRef: `patient:${patientUserId}:${recordId}`, actorUserId: actor.userId, actorRole: actor.role, accessType: 'DOWNLOAD', outcome: 'ALLOW', consentId: actor.consentId } });
    await this.audit.record({ actorUserId: actor.userId, action: 'HEALTH_RECORD_FILE_OPENED', resourceType: 'HealthRecord', resourceId: recordId, context: { role: actor.role, patientUserId }, ip });
    return signed;
  }

  private kindOf(recordId: string): RecordKind | null {
    const kind = recordId.split(':')[0];
    return kind === 'upload' ? 'UPLOADED_DOC' : kind === 'lab-result' ? 'DIAGNOSTIC_RESULT' : null;
  }

  private scopeOf(c: { scope: unknown }): { recordTypes: RecordKind[]; doctorId: string } {
    const s = (c.scope ?? {}) as { recordTypes?: RecordKind[]; doctorId?: string };
    return { recordTypes: Array.isArray(s.recordTypes) ? s.recordTypes : [], doctorId: s.doctorId ?? '' };
  }

  private consentView(c: { id: string; status: string; validFrom: Date; validUntil: Date; grantedAt: Date; revokedAt: Date | null; scope: unknown }, doctorName: string) {
    const expired = c.status === 'ACTIVE' && c.validUntil <= new Date();
    const scope = this.scopeOf(c);
    return { consentId: c.id, doctor: { doctorId: scope.doctorId, fullName: doctorName }, recordTypes: scope.recordTypes, status: expired ? 'EXPIRED' : c.status, validFrom: c.validFrom, validUntil: c.validUntil, grantedAt: c.grantedAt, revokedAt: c.revokedAt };
  }

  private uploadItem(r: { id: string; title: string | null; summary: string | null; occurredAt: Date | null; createdAt: Date }): TimelineItem {
    return { recordId: `upload:${r.id}`, type: 'UPLOADED_DOC', occurredAt: r.occurredAt ?? r.createdAt, title: r.title ?? '', summary: r.summary, hasFile: true, details: {} };
  }

  /** The timeline, newest first, of the chosen kinds. */
  private async compose(patientUserId: string, kinds: readonly RecordKind[]): Promise<TimelineItem[]> {
    const want = new Set(kinds);
    const items: TimelineItem[] = [];
    if (want.has('APPOINTMENT')) {
      for (const a of await this.doctors.appointmentsOf(patientUserId)) {
        items.push({
          recordId: `appointment:${a.appointmentId}`,
          type: 'APPOINTMENT',
          occurredAt: a.scheduledStart,
          title: a.doctor.fullName,
          summary: a.doctor.specialty,
          hasFile: false,
          details: { status: a.status, appointmentType: a.appointmentType },
        });
      }
    }
    if (want.has('CONSULT_NOTE') || want.has('E_PRESCRIPTION')) {
      const sessions = await this.prisma.consultationSession.findMany({ where: { patientUserId }, include: { notes: { orderBy: { version: 'desc' }, take: 1 }, ePrescriptions: true }, take: 500 });
      for (const s of sessions) {
        const doctor = await this.doctors.doctorById(s.doctorId);
        const note = s.notes[0];
        if (want.has('CONSULT_NOTE') && s.status === 'ENDED' && note) {
          items.push({
            recordId: `consultation:${s.id}`,
            type: 'CONSULT_NOTE',
            occurredAt: s.endedAt ?? s.updatedAt,
            title: doctor?.fullName ?? '',
            summary: note.diagnosis,
            hasFile: false,
            details: { diagnosis: note.diagnosis, advice: note.advice, version: note.version },
          });
        }
        if (want.has('E_PRESCRIPTION')) {
          for (const e of s.ePrescriptions) {
            const data = (e.items ?? {}) as { validUntil?: string; lines?: Array<{ productName: string; quantity: number; refills: number; instructions: string }> };
            const lines = data.lines ?? [];
            items.push({
              recordId: `e-prescription:${e.id}`,
              type: 'E_PRESCRIPTION',
              occurredAt: e.issuedAt,
              title: doctor?.fullName ?? '',
              summary: lines.map((l) => l.productName).join(', '),
              hasFile: false,
              details: { prescriptionId: e.prescriptionId, validUntil: data.validUntil ?? null, items: lines },
            });
          }
        }
      }
    }
    if (want.has('DIAGNOSTIC_RESULT')) {
      for (const r of await this.labs.resultsOf(patientUserId)) {
        items.push({
          recordId: `lab-result:${r.resultId}`,
          type: 'DIAGNOSTIC_RESULT',
          occurredAt: r.issuedAt,
          title: r.testName,
          summary: r.analytes.map((a) => [a.name, a.value, a.unit].filter(Boolean).join(' ')).join(' · ') || null,
          hasFile: r.hasFile,
          details: { bookingId: r.bookingId, bookingNumber: r.bookingNumber, corrected: r.corrected, analytes: r.analytes },
        });
      }
    }
    if (want.has('UPLOADED_DOC')) {
      const uploads = await this.prisma.healthRecord.findMany({ where: { ownerUserId: patientUserId, recordType: 'UPLOADED_DOC', deletedAt: null }, take: 500 });
      for (const u of uploads) items.push(this.uploadItem(u));
    }
    return items.sort((a, b) => (b.occurredAt?.getTime() ?? 0) - (a.occurredAt?.getTime() ?? 0));
  }
}
