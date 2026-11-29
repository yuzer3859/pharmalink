import { createDomainEvent, DomainEvent } from '../../../shared/events/domain-event';
import { ApiException } from '../../../shared/errors/api-exception';
import { ErrorCode } from '../../../shared/errors/error-codes';

/** Work 177 policy for consultations (module-12 §3.1, BRULE-37). */
export const ConsultationPolicy = {
  /** The room opens (join, chat) this long before the appointment starts. */
  OPENS_EARLY_MINUTES: 15,
  /** A doctor can start a consultation until this long after the appointment's end. */
  START_LATE_HOURS: 2,
  /** A message is at most this long. */
  MAX_MESSAGE_LENGTH: 2000,
  /** The doctor adds or corrects notes up to this long after the end. */
  NOTES_DAYS_AFTER_END: 7,
  /** At most this many messages per read. */
  PAGE: 200,
  /** Work 178: an e-prescription holds at most this many medicines, valid this many days by default. */
  MAX_RX_ITEMS: 10,
  RX_VALID_DAYS: 30,
} as const;

export const ConsultationErrors = {
  notFound: () => new ApiException(ErrorCode.CONSULTATION_NOT_FOUND, 'Consultation not found.'),
  notActive: (status: string) => new ApiException(ErrorCode.SESSION_NOT_ACTIVE, `This consultation is ${status.toLowerCase().replace(/_/g, ' ')}.`, { status }),
  notYet: (opensAt: Date) => ApiException.businessRule('The consultation room opens 15 minutes before the appointment.', { code: 'NOT_OPEN_YET', opensAt: opensAt.toISOString() }),
  doctorOnly: () => new ApiException(ErrorCode.FORBIDDEN, 'Only the doctor can do that.'),
  videoUnavailable: () =>
    new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, 'Video calls are not available yet. Use the chat for this consultation.', { code: 'VIDEO_UNAVAILABLE' }),
};

export const ConsultationEventType = {
  /** The doctor started the consultation; the patient is told to join. */
  Started: 'consultation.session.started',
  /** The consultation ended; the doctor's advice is in the app. */
  Ended: 'consultation.session.ended',
  /** Work 178: the doctor issued an e-prescription; the patient can buy it. */
  PrescriptionIssued: 'consultation.e_prescription.issued',
} as const;

export interface ConsultationEventPayload {
  sessionId: string;
  appointmentId: string;
  patientUserId: string;
  recipientUserIds: string[];
  doctorName: string;
}

export function consultationEvent(type: (typeof ConsultationEventType)[keyof typeof ConsultationEventType], payload: ConsultationEventPayload): DomainEvent<ConsultationEventPayload> {
  return createDomainEvent({ type, aggregateType: 'ConsultationSession', aggregateId: payload.sessionId, payload });
}
