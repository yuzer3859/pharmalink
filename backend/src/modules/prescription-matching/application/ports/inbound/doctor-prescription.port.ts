export const DOCTOR_PRESCRIPTION_PORT = Symbol('DOCTOR_PRESCRIPTION_PORT');

export interface DoctorPrescriptionLineInput {
  catalogProductId: string;
  /** How much is supplied in all (packs or units, as the catalogue sells it). */
  quantity: number;
  /** Times it may be supplied again; 0 for once. */
  refills: number;
  /** How to take it, e.g. "1 tablet twice a day after food for 7 days". */
  instructions: string;
}

export interface DoctorPrescriptionInput {
  customerUserId: string;
  doctorUserId: string;
  doctorId: string;
  doctorName: string;
  issuedAt: Date;
  expiresAt: Date;
  lines: DoctorPrescriptionLineInput[];
}

export interface DoctorPrescriptionResult {
  prescriptionId: string;
  lines: Array<{ lineId: string; catalogProductId: string; productName: string; quantity: number; refills: number; instructions: string }>;
}

/**
 * Work 178: Module 05's inbound port for a doctor's e-prescription (module-12 §7, BRULE-38). The
 * prescription is registered APPROVED at once — doctor-issued, so no pharmacist review and no
 * file — with one line per product, so the same gate, dispensing ledger and anti-reuse controls
 * apply at checkout as for any approved prescription. Unknown or inactive products are refused.
 */
export interface IDoctorPrescriptionPort {
  issue(input: DoctorPrescriptionInput): Promise<DoctorPrescriptionResult>;
}
