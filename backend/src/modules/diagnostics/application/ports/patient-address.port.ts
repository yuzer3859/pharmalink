export const LAB_PATIENT_ADDRESS_PORT = Symbol('LAB_PATIENT_ADDRESS_PORT');

/** Where a collector goes, and how to reach the person there. */
export interface LabPatientAddress {
  addressId: string;
  recipientName: string;
  recipientPhone: string;
  city: string | null;
  subcity: string | null;
  woreda: string | null;
  landmark: string | null;
  addressLine: string | null;
  lat: number | null;
  lng: number | null;
}

/**
 * Work 174: Module 11's own read into Module 02's saved addresses (ADR-002), for home sample
 * collection. Ownership is part of the query: another person's address reads as missing. The
 * booking keeps a snapshot, so a later edit never moves a booked visit.
 */
export interface ILabPatientAddressPort {
  addressOf(addressId: string, patientUserId: string): Promise<LabPatientAddress | null>;
}
