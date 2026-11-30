import { randomUUID } from 'crypto';
import { Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../../../shared/audit/audit.service';
import { ApiException } from '../../../shared/errors/api-exception';
import { ErrorCode } from '../../../shared/errors/error-codes';
import { OutboxService } from '../../../shared/outbox/outbox.service';
import { PrismaService } from '../../../shared/prisma/prisma.service';
import {
  DOCUMENT_STORAGE_PORT,
  documentRef,
  parseDocumentRef,
  UPLOAD_URL_TTL_SECONDS,
  type IDocumentStoragePort,
} from '../../../shared/storage/document-storage.port';
import { doctorEvent, DoctorErrors, DoctorEventType, isDoctorListed } from '../domain/doctor-rules';

export const DOCTOR_PHOTO_TYPES = ['image/jpeg', 'image/png'] as const;
export const MAX_DOCTOR_PHOTO_BYTES = 5 * 1024 * 1024;
const NAMESPACE = 'doctor-photo';
/** How long a photo link lasts; the browser may keep the image this long. */
const PHOTO_LINK_SECONDS = 600;

/**
 * Work 189: a doctor's profile photo. The doctor uploads it from the doctor portal (a JPEG or PNG
 * up to 5 MB, through a signed upload under `doc:doctor-photo/<doctorId>/…`), replaces or removes
 * it; patients see it wherever the doctor appears. It is served at `GET /doctors/:id/photo`,
 * which redirects to a short-lived signed link, and only for a doctor patients can see.
 */
@Injectable()
export class DoctorPhotoService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(DOCUMENT_STORAGE_PORT) private readonly storage: IDocumentStoragePort,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async requestUpload(userId: string, contentType: string, bytes: number) {
    const doctor = await this.own(userId);
    if (!(DOCTOR_PHOTO_TYPES as readonly string[]).includes(contentType)) throw ApiException.validation('A photo must be a JPEG or PNG.', { field: 'contentType' });
    if (!Number.isInteger(bytes) || bytes < 1 || bytes > MAX_DOCTOR_PHOTO_BYTES) throw ApiException.validation('A photo must be up to 5 MB.', { field: 'bytes' });
    if (!this.storage.available) throw new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, 'File uploads are not available.');
    const storageRef = documentRef(NAMESPACE, doctor.id, randomUUID());
    const upload = await this.storage.signUpload(parseDocumentRef(storageRef)!, contentType, bytes, UPLOAD_URL_TTL_SECONDS);
    return { storageRef, upload };
  }

  async setPhoto(userId: string, storageRef: string) {
    const doctor = await this.own(userId);
    const ref = parseDocumentRef(storageRef);
    if (!ref || ref.namespace !== NAMESPACE || ref.ownerId !== doctor.id) throw ApiException.validation('The photo must be one of your uploads.', { field: 'storageRef' });
    const info = await this.storage.describe(ref);
    if (!info) throw new ApiException(ErrorCode.DOCUMENT_NOT_STORED, 'The photo has not been uploaded yet.');
    if (!(DOCTOR_PHOTO_TYPES as readonly string[]).includes(info.contentType)) throw ApiException.validation('A photo must be a JPEG or PNG.', { field: 'storageRef' });
    await this.save(userId, doctor.id, storageRef, 'DOCTOR_PHOTO_SET');
    return { photoPath: `/doctors/${doctor.id}/photo` };
  }

  async removePhoto(userId: string) {
    const doctor = await this.own(userId);
    if (doctor.photoUrl) await this.save(userId, doctor.id, null, 'DOCTOR_PHOTO_REMOVED');
    return { photoPath: null };
  }

  /** A short-lived link to a listed doctor's photo, or 404. */
  async photoLink(doctorId: string): Promise<string> {
    const doctor = await this.prisma.doctorProfile.findFirst({ where: { id: doctorId, deletedAt: null } });
    if (!doctor || !isDoctorListed(doctor) || !doctor.photoUrl) throw ApiException.notFound('Photo not found.');
    const ref = parseDocumentRef(doctor.photoUrl);
    const info = ref ? await this.storage.describe(ref) : null;
    if (!ref || !info) throw ApiException.notFound('Photo not found.');
    return (await this.storage.signRead(ref, info.contentType, PHOTO_LINK_SECONDS)).url;
  }

  private async own(userId: string) {
    const doctor = await this.prisma.doctorProfile.findFirst({ where: { userId, deletedAt: null } });
    if (!doctor) throw DoctorErrors.notFound();
    return doctor;
  }

  private async save(userId: string, doctorId: string, photoUrl: string | null, action: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.doctorProfile.update({ where: { id: doctorId }, data: { photoUrl } });
      await this.audit.record({ actorUserId: userId, action, resourceType: 'DoctorProfile', resourceId: doctorId }, tx);
      // Search shows the photo too, so the doctor's search entry is refreshed.
      await this.outbox.write(doctorEvent(DoctorEventType.DoctorProfileChanged, { doctorId, reason: action }), tx as never);
    });
  }
}
