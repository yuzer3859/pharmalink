export const DOCTOR_CONSULTATION_PORT = Symbol('DOCTOR_CONSULTATION_PORT');

/** A doctor appointment, as a consultation needs it. */
export interface ConsultationAppointment {
  appointmentId: string;
  appointmentType: 'IN_PERSON' | 'TELEMEDICINE';
  status: string;
  scheduledStart: Date;
  scheduledEnd: Date;
  patientUserId: string;
  doctor: {
    doctorId: string;
    userId: string;
    fullName: string;
    specialty: string | null;
    /** ACTIVE with a licence that has not expired. */
    verified: boolean;
  };
}

/**
 * Work 177: Module 10's inbound port for Module 12 consultations. A consultation reads the
 * appointment it belongs to and moves it along: IN_PROGRESS when the doctor starts the
 * consultation, COMPLETED when it ends. Each move is conditional, appended to the appointment's
 * status history and audited, and a repeat is a no-op.
 */
export interface IDoctorConsultationPort {
  appointment(appointmentId: string): Promise<ConsultationAppointment | null>;
  /** The doctor profile of an account, or null. */
  doctorOfUser(userId: string): Promise<ConsultationAppointment['doctor'] | null>;
  markInProgress(appointmentId: string, doctorUserId: string): Promise<void>;
  markCompleted(appointmentId: string, doctorUserId: string): Promise<void>;
}
