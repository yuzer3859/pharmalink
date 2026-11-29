import { randomUUID } from 'crypto';
import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../../shared/audit/audit.service';
import { ApiException } from '../../../shared/errors/api-exception';
import { ErrorCode } from '../../../shared/errors/error-codes';
import { OutboxService } from '../../../shared/outbox/outbox.service';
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
import { DOCTOR_CONSULTATION_PORT, type ConsultationAppointment, type IDoctorConsultationPort } from '../../doctors/application/ports/inbound/doctor-consultation.port';
import { ConsultationErrors, consultationEvent, ConsultationEventType, ConsultationPolicy } from '../domain/consultation-rules';

type SessionRow = Prisma.ConsultationSessionGetPayload<object>;
type Role = 'DOCTOR' | 'PATIENT';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const NAMESPACE = 'consult-chat';
/** Appointment statuses that end a consultation that has not taken place. */
const APPOINTMENT_GONE = ['CANCELLED', 'NO_SHOW', 'RESCHEDULED', 'EXPIRED'];

/**
 * Work 177: consultations for telemedicine appointments (module-12 §3.1, §6, BRULE-37).
 *
 * A session belongs to one TELEMEDICINE appointment and is opened by either of its two people —
 * the appointment's patient or its doctor; nobody else can see it (404). The room opens 15 minutes
 * before the start: both can join and chat (text and files, each file through a signed upload and
 * a 5-minute, audited link). The doctor starts the consultation (the appointment is IN_PROGRESS and
 * the patient is told) and ends it (COMPLETED; the duration is kept). Notes are versioned: every
 * save is a new version; the patient sees the latest diagnosis and advice once it ends, the doctor
 * sees every version. Video is not wired to a media provider yet: asking for a video token says so,
 * and the consultation runs as chat. Media is never stored.
 */
@Injectable()
export class ConsultationService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(DOCTOR_CONSULTATION_PORT) private readonly appointments: IDoctorConsultationPort,
    @Inject(DOCUMENT_STORAGE_PORT) private readonly storage: IDocumentStoragePort,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  /** The consultation of an appointment, opened on first use by its patient or its doctor. */
  async forAppointment(userId: string, appointmentId: string) {
    const appt = await this.appointments.appointment(appointmentId);
    const role = appt ? this.roleIn(appt, userId) : null;
    if (!appt || !role) throw ConsultationErrors.notFound();
    if (appt.appointmentType !== 'TELEMEDICINE') throw ApiException.businessRule('This is an in-person appointment; there is no online consultation.', { code: 'NOT_TELEMEDICINE' });
    let session = await this.prisma.consultationSession.findUnique({ where: { appointmentId } });
    if (!session) {
      if (APPOINTMENT_GONE.includes(appt.status)) throw ConsultationErrors.notActive(appt.status);
      try {
        session = await this.prisma.consultationSession.create({
          data: {
            appointmentId,
            doctorId: appt.doctor.doctorId,
            patientUserId: appt.patientUserId,
            participants: { create: [{ userId: appt.doctor.userId, role: 'DOCTOR' }, { userId: appt.patientUserId, role: 'PATIENT' }] },
          },
        });
        await this.audit.record({ actorUserId: userId, action: 'CONSULTATION_OPENED', resourceType: 'ConsultationSession', resourceId: session.id, context: { appointmentId } });
      } catch (error) {
        // Both people opened it at once: the other request created it.
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
        session = await this.prisma.consultationSession.findUniqueOrThrow({ where: { appointmentId } });
      }
    }
    return this.view(userId, session.id);
  }

  async view(userId: string, sessionId: string) {
    const { session, appt, role } = await this.access(userId, sessionId);
    const notes = await this.prisma.consultationNote.findMany({ where: { sessionId }, orderBy: { version: 'asc' } });
    const latest = notes.at(-1) ?? null;
    const opensAt = this.opensAt(appt);
    return {
      sessionId: session.id,
      appointmentId: session.appointmentId,
      status: session.status,
      role,
      scheduledStart: appt.scheduledStart,
      scheduledEnd: appt.scheduledEnd,
      opensAt,
      startedAt: session.startedAt,
      endedAt: session.endedAt,
      durationSeconds: session.durationSeconds,
      doctor: { doctorId: appt.doctor.doctorId, fullName: appt.doctor.fullName, specialty: appt.doctor.specialty },
      ...(role === 'DOCTOR' ? { patient: { userId: appt.patientUserId } } : {}),
      canChat: this.chatOpen(session, appt),
      canStart: role === 'DOCTOR' && ['SCHEDULED', 'WAITING'].includes(session.status) && Date.now() >= opensAt.getTime(),
      canEnd: role === 'DOCTOR' && session.status === 'IN_PROGRESS',
      video: { available: false },
      notes:
        role === 'DOCTOR'
          ? notes.map((n) => ({ noteId: n.id, version: n.version, diagnosis: n.diagnosis, notes: n.notes, advice: n.advice, createdAt: n.createdAt }))
          : undefined,
      summary: role === 'PATIENT' && session.status === 'ENDED' && latest ? { diagnosis: latest.diagnosis, advice: latest.advice, version: latest.version, updatedAt: latest.createdAt } : null,
    };
  }

  /** Marks the caller as joined; the first arrival moves a scheduled room to WAITING. */
  async join(userId: string, sessionId: string) {
    const { session, appt } = await this.access(userId, sessionId);
    this.assertLive(session);
    if (Date.now() < this.opensAt(appt).getTime()) throw ConsultationErrors.notYet(this.opensAt(appt));
    await this.prisma.$transaction(async (tx) => {
      await tx.sessionParticipant.updateMany({ where: { sessionId, userId, joinedAt: null }, data: { joinedAt: new Date() } });
      await tx.sessionParticipant.updateMany({ where: { sessionId, userId }, data: { leftAt: null } });
      await tx.consultationSession.updateMany({ where: { id: sessionId, status: 'SCHEDULED' }, data: { status: 'WAITING' } });
    });
    return this.view(userId, sessionId);
  }

  async start(userId: string, sessionId: string) {
    const { session, appt, role } = await this.access(userId, sessionId);
    if (role !== 'DOCTOR') throw ConsultationErrors.doctorOnly();
    this.assertLive(session);
    if (!['SCHEDULED', 'WAITING'].includes(session.status)) throw ConsultationErrors.notActive(session.status);
    if (Date.now() < this.opensAt(appt).getTime()) throw ConsultationErrors.notYet(this.opensAt(appt));
    if (Date.now() > appt.scheduledEnd.getTime() + ConsultationPolicy.START_LATE_HOURS * HOUR) {
      throw ApiException.businessRule('This appointment is long over; it can no longer be started.', { code: 'TOO_LATE' });
    }
    await this.prisma.$transaction(async (tx) => {
      const moved = await tx.consultationSession.updateMany({ where: { id: sessionId, status: session.status }, data: { status: 'IN_PROGRESS', startedAt: new Date() } });
      if (moved.count !== 1) throw ConsultationErrors.notActive('changed just now');
      await tx.sessionParticipant.updateMany({ where: { sessionId, userId, joinedAt: null }, data: { joinedAt: new Date() } });
      await this.audit.record({ actorUserId: userId, action: 'CONSULTATION_STARTED', resourceType: 'ConsultationSession', resourceId: sessionId, context: { appointmentId: appt.appointmentId } }, tx);
      await this.outbox.write(consultationEvent(ConsultationEventType.Started, this.payload(session, appt)), tx as never);
    });
    await this.appointments.markInProgress(appt.appointmentId, userId);
    return this.view(userId, sessionId);
  }

  async end(userId: string, sessionId: string) {
    const { session, appt, role } = await this.access(userId, sessionId);
    if (role !== 'DOCTOR') throw ConsultationErrors.doctorOnly();
    if (session.status !== 'IN_PROGRESS') throw ConsultationErrors.notActive(session.status);
    const endedAt = new Date();
    await this.prisma.$transaction(async (tx) => {
      const moved = await tx.consultationSession.updateMany({
        where: { id: sessionId, status: 'IN_PROGRESS' },
        data: { status: 'ENDED', endedAt, durationSeconds: session.startedAt ? Math.max(0, Math.round((endedAt.getTime() - session.startedAt.getTime()) / 1000)) : null },
      });
      if (moved.count !== 1) throw ConsultationErrors.notActive('changed just now');
      await tx.sessionParticipant.updateMany({ where: { sessionId, leftAt: null, joinedAt: { not: null } }, data: { leftAt: endedAt } });
      await this.audit.record({ actorUserId: userId, action: 'CONSULTATION_ENDED', resourceType: 'ConsultationSession', resourceId: sessionId, context: { appointmentId: appt.appointmentId } }, tx);
      await this.outbox.write(consultationEvent(ConsultationEventType.Ended, this.payload(session, appt)), tx as never);
    });
    await this.appointments.markCompleted(appt.appointmentId, userId);
    return this.view(userId, sessionId);
  }

  /** Video needs a media provider, which is not configured; the consultation runs as chat. */
  async videoToken(userId: string, sessionId: string): Promise<never> {
    await this.access(userId, sessionId);
    throw ConsultationErrors.videoUnavailable();
  }

  // --- Chat -----------------------------------------------------------------------------------

  async messages(userId: string, sessionId: string, after?: Date) {
    const { session } = await this.access(userId, sessionId);
    const rows = await this.prisma.chatMessage.findMany({
      where: { sessionId, ...(after ? { sentAt: { gt: after } } : {}) },
      orderBy: [{ sentAt: 'asc' }, { id: 'asc' }],
      take: ConsultationPolicy.PAGE,
    });
    return rows.map((m) => ({
      messageId: m.id,
      from: m.senderUserId === session.patientUserId ? ('PATIENT' as const) : ('DOCTOR' as const),
      mine: m.senderUserId === userId,
      body: m.body,
      hasAttachment: !!m.attachmentRef,
      sentAt: m.sentAt,
    }));
  }

  async send(userId: string, sessionId: string, input: { body?: string; attachmentRef?: string }) {
    const { session, appt } = await this.access(userId, sessionId);
    if (!this.chatOpen(session, appt)) {
      if (Date.now() < this.opensAt(appt).getTime()) throw ConsultationErrors.notYet(this.opensAt(appt));
      throw ConsultationErrors.notActive(session.status);
    }
    const body = input.body?.trim() ?? '';
    if (!body && !input.attachmentRef) throw ApiException.validation('Write a message or attach a file.', { fields: ['body', 'attachmentRef'] });
    if (body.length > ConsultationPolicy.MAX_MESSAGE_LENGTH) throw ApiException.validation(`A message is at most ${ConsultationPolicy.MAX_MESSAGE_LENGTH} characters.`, { field: 'body' });
    if (input.attachmentRef) {
      const ref = parseDocumentRef(input.attachmentRef);
      if (!ref || ref.namespace !== NAMESPACE || ref.ownerId !== sessionId) throw ApiException.validation('The file must be uploaded for this consultation.', { field: 'attachmentRef' });
      if (!(await this.storage.describe(ref))) throw new ApiException(ErrorCode.DOCUMENT_NOT_STORED, 'The file has not been uploaded yet.');
    }
    const message = await this.prisma.chatMessage.create({ data: { sessionId, senderUserId: userId, body: body || null, attachmentRef: input.attachmentRef ?? null } });
    return { messageId: message.id, from: userId === session.patientUserId ? 'PATIENT' : 'DOCTOR', mine: true, body: message.body, hasAttachment: !!message.attachmentRef, sentAt: message.sentAt };
  }

  async requestAttachmentUpload(userId: string, sessionId: string, contentType: string, bytes: number) {
    const { session, appt } = await this.access(userId, sessionId);
    if (!this.chatOpen(session, appt)) throw ConsultationErrors.notActive(session.status);
    if (!(ALLOWED_DOCUMENT_CONTENT_TYPES as readonly string[]).includes(contentType)) throw ApiException.validation(`A file must be one of ${ALLOWED_DOCUMENT_CONTENT_TYPES.join(', ')}.`, { field: 'contentType' });
    if (!Number.isInteger(bytes) || bytes < 1 || bytes > MAX_DOCUMENT_BYTES) throw ApiException.validation('A file must be up to 10 MB.', { field: 'bytes' });
    if (!this.storage.available) throw new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, 'File uploads are not available.');
    const storageRef = documentRef(NAMESPACE, sessionId, randomUUID());
    const upload = await this.storage.signUpload(parseDocumentRef(storageRef)!, contentType, bytes, UPLOAD_URL_TTL_SECONDS);
    return { storageRef, upload };
  }

  /** A 5-minute link to a shared file; every link is audited. */
  async attachmentLink(userId: string, sessionId: string, messageId: string, ip: string | null) {
    const { role } = await this.access(userId, sessionId);
    const message = await this.prisma.chatMessage.findFirst({ where: { id: messageId, sessionId } });
    if (!message?.attachmentRef) throw ApiException.notFound('File not found.');
    const ref = parseDocumentRef(message.attachmentRef)!;
    const info = await this.storage.describe(ref);
    if (!info) throw new ApiException(ErrorCode.DOCUMENT_NOT_STORED, 'The file is not available.');
    const signed = await this.storage.signRead(ref, info.contentType, PREVIEW_URL_TTL_SECONDS);
    await this.audit.record({ actorUserId: userId, action: 'CONSULTATION_FILE_OPENED', resourceType: 'ChatMessage', resourceId: message.id, context: { sessionId, role }, ip });
    return { url: signed.url, expiresAt: signed.expiresAt, contentType: info.contentType };
  }

  // --- Notes ----------------------------------------------------------------------------------

  /** The doctor saves notes; each save is a new version (a correction never overwrites). */
  async saveNotes(userId: string, sessionId: string, input: { diagnosis?: string; notes?: string; advice?: string }) {
    const { session, role } = await this.access(userId, sessionId);
    if (role !== 'DOCTOR') throw ConsultationErrors.doctorOnly();
    const closedAt = session.endedAt ? session.endedAt.getTime() + ConsultationPolicy.NOTES_DAYS_AFTER_END * DAY : Infinity;
    if (!['IN_PROGRESS', 'ENDED'].includes(session.status) || Date.now() > closedAt) throw ConsultationErrors.notActive(session.status);
    const clean = (v?: string) => (v?.trim() ? v.trim() : null);
    const data = { diagnosis: clean(input.diagnosis), notes: clean(input.notes), advice: clean(input.advice) };
    if (!data.diagnosis && !data.notes && !data.advice) throw ApiException.validation('Write a diagnosis, notes or advice.', { fields: ['diagnosis', 'notes', 'advice'] });
    const note = await this.prisma.$transaction(async (tx) => {
      const previous = await tx.consultationNote.findFirst({ where: { sessionId }, orderBy: { version: 'desc' } });
      const created = await tx.consultationNote.create({ data: { sessionId, version: (previous?.version ?? 0) + 1, supersedesId: previous?.id ?? null, authorDoctorId: session.doctorId, ...data } });
      await this.audit.record({ actorUserId: userId, action: previous ? 'CONSULTATION_NOTES_CORRECTED' : 'CONSULTATION_NOTES_SAVED', resourceType: 'ConsultationSession', resourceId: sessionId, context: { version: created.version } }, tx);
      return created;
    });
    return { noteId: note.id, version: note.version, session: await this.view(userId, sessionId) };
  }

  // --- Helpers --------------------------------------------------------------------------------

  /** The session if the caller is its patient or doctor (404 otherwise); cancelled with its appointment. */
  private async access(userId: string, sessionId: string): Promise<{ session: SessionRow; appt: ConsultationAppointment; role: Role }> {
    let session = await this.prisma.consultationSession.findUnique({ where: { id: sessionId } });
    const appt = session ? await this.appointments.appointment(session.appointmentId) : null;
    const role = appt ? this.roleIn(appt, userId) : null;
    if (!session || !appt || !role) throw ConsultationErrors.notFound();
    if (APPOINTMENT_GONE.includes(appt.status) && ['SCHEDULED', 'WAITING'].includes(session.status)) {
      await this.prisma.consultationSession.updateMany({ where: { id: session.id, status: { in: ['SCHEDULED', 'WAITING'] } }, data: { status: 'CANCELLED' } });
      session = { ...session, status: 'CANCELLED' };
    }
    return { session, appt, role };
  }

  private roleIn(appt: ConsultationAppointment, userId: string): Role | null {
    if (appt.doctor.userId === userId) return 'DOCTOR';
    if (appt.patientUserId === userId) return 'PATIENT';
    return null;
  }

  private opensAt(appt: ConsultationAppointment) {
    return new Date(appt.scheduledStart.getTime() - ConsultationPolicy.OPENS_EARLY_MINUTES * MINUTE);
  }

  private chatOpen(session: SessionRow, appt: ConsultationAppointment) {
    return ['SCHEDULED', 'WAITING', 'IN_PROGRESS'].includes(session.status) && Date.now() >= this.opensAt(appt).getTime();
  }

  private assertLive(session: SessionRow) {
    if (['ENDED', 'CANCELLED'].includes(session.status)) throw ConsultationErrors.notActive(session.status);
  }

  private payload(session: SessionRow, appt: ConsultationAppointment) {
    return { sessionId: session.id, appointmentId: appt.appointmentId, patientUserId: appt.patientUserId, recipientUserIds: [appt.patientUserId], doctorName: appt.doctor.fullName };
  }
}
