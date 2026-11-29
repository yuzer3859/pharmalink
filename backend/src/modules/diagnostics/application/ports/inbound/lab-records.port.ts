export const LAB_RECORDS_PORT = Symbol('LAB_RECORDS_PORT');

/** One test's current result, as the health-records timeline shows it. */
export interface LabRecord {
  resultId: string;
  bookingId: string;
  bookingNumber: string;
  providerId: string;
  testName: string;
  issuedAt: Date | null;
  version: number;
  corrected: boolean;
  hasFile: boolean;
  analytes: Array<{ name: string; value: string | null; unit: string | null; referenceRange: string | null; flag: string | null }>;
}

/**
 * Work 179: Module 11's inbound port for Module 12's health records. It lists a patient's current
 * lab results (the latest READY version of each test) and signs a 5-minute link to one result's
 * file for the patient or for a doctor the patient has given access to (Module 12 checks the
 * consent); every link is written to `result_access_log`.
 */
export interface ILabRecordsPort {
  resultsOf(patientUserId: string): Promise<LabRecord[]>;
  resultFileLink(patientUserId: string, resultId: string, actor: { userId: string; role: 'PATIENT' | 'DOCTOR' }): Promise<{ url: string; expiresAt: Date; contentType: string } | null>;
}
