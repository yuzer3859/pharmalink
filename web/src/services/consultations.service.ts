import { ApiError } from './apiClient';
import { authService, type SessionRequest } from './auth.service';

/** Work 180: the doctor's consultations, e-prescriptions and shared records (Works 177–179). */

export type SessionStatus = 'SCHEDULED' | 'WAITING' | 'IN_PROGRESS' | 'ENDED' | 'CANCELLED';

export interface ConsultationNote {
  noteId: string;
  version: number;
  diagnosis: string | null;
  notes: string | null;
  advice: string | null;
  createdAt: string;
}

export interface EPrescription {
  ePrescriptionId: string;
  prescriptionId: string | null;
  issuedAt: string;
  validUntil: string | null;
  items: Array<{ catalogProductId: string; productName: string; quantity: number; refills: number; instructions: string }>;
}

export interface Consultation {
  sessionId: string;
  appointmentId: string;
  status: SessionStatus;
  role: 'DOCTOR' | 'PATIENT';
  scheduledStart: string;
  scheduledEnd: string;
  opensAt: string;
  startedAt: string | null;
  endedAt: string | null;
  durationSeconds: number | null;
  doctor: { doctorId: string; fullName: string; specialty: string | null };
  patient?: { userId: string };
  canChat: boolean;
  canStart: boolean;
  canEnd: boolean;
  canPrescribe: boolean;
  video: { available: boolean; provider?: 'jitsi' | null };
  notes?: ConsultationNote[];
  ePrescriptions: EPrescription[];
}

export interface ChatMessage {
  messageId: string;
  from: 'DOCTOR' | 'PATIENT';
  mine: boolean;
  body: string | null;
  hasAttachment: boolean;
  sentAt: string;
}

export interface MedicineHit {
  id: string;
  nameEn: string | null;
  genericName: string | null;
  rxClassification: string | null;
}

export interface PrescriptionLineForm {
  medicine: MedicineHit | null;
  quantity: string;
  refills: string;
  instructions: string;
}

export interface SharedPatient {
  consentId: string;
  patient: { userId: string; email: string | null; phone: string | null };
  recordTypes: string[];
  validUntil: string;
}

export interface TimelineItem {
  recordId: string;
  type: 'APPOINTMENT' | 'CONSULT_NOTE' | 'E_PRESCRIPTION' | 'DIAGNOSTIC_RESULT' | 'UPLOADED_DOC';
  occurredAt: string | null;
  title: string;
  summary: string | null;
  hasFile: boolean;
  details: Record<string, unknown>;
}

export const RECORD_TYPE_LABELS: Record<TimelineItem['type'], string> = {
  APPOINTMENT: 'Appointment',
  CONSULT_NOTE: 'Consultation',
  E_PRESCRIPTION: 'E-prescription',
  DIAGNOSTIC_RESULT: 'Lab result',
  UPLOADED_DOC: 'Document',
};

export const STATUS_LABELS: Record<SessionStatus, string> = {
  SCHEDULED: 'Not open yet',
  WAITING: 'Waiting room',
  IN_PROGRESS: 'In progress',
  ENDED: 'Ended',
  CANCELLED: 'Cancelled',
};

export const CHAT_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export const MAX_CHAT_FILE_BYTES = 10 * 1024 * 1024;

export const medicineName = (m: MedicineHit) => m.nameEn?.trim() || m.genericName?.trim() || 'Medicine';
export const emptyLine = (): PrescriptionLineForm => ({ medicine: null, quantity: '1', refills: '0', instructions: '' });

/** What is wrong with an e-prescription before it is issued, or null. */
export function prescriptionProblem(lines: PrescriptionLineForm[]): string | null {
  if (lines.length === 0) return 'Add at least one medicine.';
  if (lines.length > 10) return 'An e-prescription holds at most 10 medicines.';
  const ids = new Set<string>();
  for (const [i, l] of lines.entries()) {
    const n = i + 1;
    if (!l.medicine) return `Choose the medicine on line ${n}.`;
    if (ids.has(l.medicine.id)) return `${medicineName(l.medicine)} appears twice.`;
    ids.add(l.medicine.id);
    const q = Number(l.quantity);
    if (!Number.isInteger(q) || q < 1 || q > 100) return `Line ${n}: the quantity is 1 to 100.`;
    const r = Number(l.refills);
    if (!Number.isInteger(r) || r < 0 || r > 5) return `Line ${n}: refills are 0 to 5.`;
    if (l.instructions.trim().length < 3) return `Line ${n}: write how to take it.`;
  }
  return null;
}

/** What is wrong with a chat file, or null. */
export function chatFileProblem(file: { type: string; size: number }): string | null {
  if (!(CHAT_FILE_TYPES as readonly string[]).includes(file.type)) return 'A file must be a PDF, JPEG or PNG.';
  if (file.size > MAX_CHAT_FILE_BYTES) return 'A file must be up to 10 MB.';
  return null;
}

/** The server's words for a refused consultation change, else the fallback. */
export function consultationErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    const code = (error.details as { code?: string } | undefined)?.code;
    if (code === 'NOT_OPEN_YET') return 'The consultation room opens 15 minutes before the appointment.';
    if (code === 'VIDEO_UNAVAILABLE') return 'Video calls are not available yet. Use the chat for this consultation.';
    if (error.code === 'DOCTOR_NOT_VERIFIED') return 'Your licence is not current, so you cannot issue prescriptions. Contact PharmaLink.';
    if (error.code === 'RECORD_CONSENT_REQUIRED') return 'This patient no longer shares these records with you.';
    if (error.code === 'SESSION_NOT_ACTIVE') return error.message || 'This consultation is not open.';
    return error.message || fallback;
  }
  return fallback;
}

export function createConsultationsService(request: SessionRequest) {
  const base = (sessionId: string) => `/consultations/${encodeURIComponent(sessionId)}`;
  return {
    open(appointmentId: string): Promise<Consultation> {
      return request(`/consultations/appointments/${encodeURIComponent(appointmentId)}`, { method: 'POST', body: {} });
    },
    get(sessionId: string): Promise<Consultation> {
      return request(base(sessionId), { method: 'GET' });
    },
    join(sessionId: string): Promise<Consultation> {
      return request(`${base(sessionId)}/join`, { method: 'POST', body: {} });
    },
    start(sessionId: string): Promise<Consultation> {
      return request(`${base(sessionId)}/start`, { method: 'POST', body: {} });
    },
    end(sessionId: string): Promise<Consultation> {
      return request(`${base(sessionId)}/end`, { method: 'POST', body: {} });
    },
    /** Work 191: the consultation's video room link. */
    videoLink(sessionId: string): Promise<{ provider: 'jitsi'; url: string; room: string }> {
      return request(`${base(sessionId)}/token`, { method: 'POST', body: {} });
    },
    async messages(sessionId: string): Promise<ChatMessage[]> {
      return (await request<{ items: ChatMessage[] }>(`${base(sessionId)}/messages`, { method: 'GET' })).items;
    },
    send(sessionId: string, input: { body?: string; attachmentRef?: string }): Promise<ChatMessage> {
      return request(`${base(sessionId)}/messages`, { method: 'POST', body: { ...(input.body?.trim() ? { body: input.body.trim() } : {}), ...(input.attachmentRef ? { attachmentRef: input.attachmentRef } : {}) } });
    },
    async uploadFile(sessionId: string, file: File, put: typeof fetch = (...args) => fetch(...args)): Promise<string> {
      const problem = chatFileProblem(file);
      if (problem) throw new ApiError(400, 'VALIDATION_ERROR', problem);
      const issued = await request<{ storageRef: string; upload: { url: string; method: 'PUT' | 'GET'; headers: Record<string, string> } }>(`${base(sessionId)}/attachments/uploads`, {
        method: 'POST',
        body: { contentType: file.type, bytes: file.size },
      });
      let stored: Response;
      try {
        stored = await put(issued.upload.url, { method: issued.upload.method, headers: { ...issued.upload.headers, 'Content-Type': file.type }, body: file });
      } catch {
        throw new ApiError(0, 'NETWORK_ERROR', 'The file could not be uploaded. Check the connection and try again.');
      }
      if (!stored.ok) throw new ApiError(stored.status, 'UPLOAD_FAILED', 'The file could not be uploaded. Try again.');
      return issued.storageRef;
    },
    attachmentLink(sessionId: string, messageId: string): Promise<{ url: string }> {
      return request(`${base(sessionId)}/messages/${encodeURIComponent(messageId)}/attachment-link`, { method: 'POST', body: {} });
    },
    saveNotes(sessionId: string, input: { diagnosis: string; notes: string; advice: string }): Promise<{ version: number; session: Consultation }> {
      const clean = (v: string) => (v.trim() ? v.trim() : undefined);
      return request(`${base(sessionId)}/notes`, { method: 'POST', body: { diagnosis: clean(input.diagnosis), notes: clean(input.notes), advice: clean(input.advice) } });
    },
    prescribe(sessionId: string, lines: PrescriptionLineForm[], validDays: number): Promise<EPrescription> {
      return request(`${base(sessionId)}/e-prescriptions`, {
        method: 'POST',
        body: {
          items: lines.map((l) => ({ catalogProductId: l.medicine!.id, quantity: Number(l.quantity), refills: Number(l.refills), instructions: l.instructions.trim() })),
          validDays,
        },
      });
    },
    async searchMedicines(q: string): Promise<MedicineHit[]> {
      const text = q.trim().slice(0, 100);
      if (text.length < 2) return [];
      const params = new URLSearchParams({ q: text, type: 'MEDICINE', size: '10' });
      return (await request<{ items: MedicineHit[] }>(`/catalog/products?${params.toString()}`, { method: 'GET' })).items;
    },
    async sharedPatients(): Promise<SharedPatient[]> {
      return (await request<{ items: SharedPatient[] }>('/doctor/records/patients', { method: 'GET' })).items;
    },
    patientTimeline(patientUserId: string): Promise<{ consentId: string; validUntil: string; recordTypes: string[]; items: TimelineItem[] }> {
      return request(`/doctor/records/patients/${encodeURIComponent(patientUserId)}/timeline`, { method: 'GET' });
    },
    patientFileLink(patientUserId: string, recordId: string): Promise<{ url: string }> {
      return request(`/doctor/records/patients/${encodeURIComponent(patientUserId)}/files/link`, { method: 'POST', body: { recordId } });
    },
  };
}

export const consultationsService = createConsultationsService(authService.request);
