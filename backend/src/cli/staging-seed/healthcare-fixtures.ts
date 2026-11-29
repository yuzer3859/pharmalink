import { FIXTURE_EMAIL_DOMAIN } from './fixtures';

/**
 * Work 183: the healthcare part of the staging baseline (Modules 09–12), so the owner can try
 * every healthcare flow in its own app: a hospital and a lab, each run by its own facility
 * administrator in the facility portal, and a doctor who practises at the hospital, in person and
 * by video, in the doctor portal. Names are invented and marked "Seed"; e-mail addresses are on the
 * reserved test domain, so no notification can reach a real inbox. The owner sets each password
 * with `npm run staging:set-password`.
 */

const email = (local: string) => `${local}@${FIXTURE_EMAIL_DOMAIN}`;

export interface HealthcareAccount {
  key: 'hospitalAdmin' | 'labAdmin' | 'doctor';
  email: string;
  purpose: string;
}

export const HEALTHCARE_ACCOUNTS: readonly HealthcareAccount[] = [
  { key: 'hospitalAdmin', email: email('facility.hospital'), purpose: 'Runs Seed Selam General Hospital in the facility portal' },
  { key: 'labAdmin', email: email('facility.lab'), purpose: 'Runs Seed Bethel Diagnostic Laboratory in the facility portal (lab times, bookings, results, home visits)' },
  { key: 'doctor', email: email('doctor.hana'), purpose: 'Dr. Hana Tesfaye (Seed) in the doctor portal: appointments, video consultations, e-prescriptions' },
];

export const SEED_HOSPITAL = {
  key: 'hospital',
  type: 'HOSPITAL' as const,
  legalName: 'Seed Selam General Hospital PLC',
  displayName: 'Seed Selam General Hospital',
  licenseNumber: 'STG/HF/183-H',
  location: { name: 'Main campus', city: 'Addis Ababa', subcity: 'Arada', addressLine: 'Churchill Avenue (seed)', lat: 9.0306, lng: 38.7496, emergencyAvailability: 'H24_7' as const, isPrimary: true },
  departments: [
    { name: 'General medicine', specialty: 'General practice' },
    { name: 'Dermatology', specialty: 'Dermatology' },
  ],
};

export const SEED_LAB = {
  key: 'lab',
  type: 'LAB' as const,
  legalName: 'Seed Bethel Diagnostic Laboratory PLC',
  displayName: 'Seed Bethel Diagnostic Laboratory',
  licenseNumber: 'STG/HF/183-L',
  location: { name: 'Bole branch', city: 'Addis Ababa', subcity: 'Bole', addressLine: 'Africa Avenue (seed)', lat: 9.0108, lng: 38.7613, isPrimary: true },
  services: [
    { type: 'LAB_TEST' as const, name: 'Complete blood count', code: 'CBC', price: 25_000, durationMinutes: 15, preparationInstructions: null },
    { type: 'LAB_TEST' as const, name: 'Lipid profile', code: 'LIPID', price: 40_000, durationMinutes: 15, preparationInstructions: 'Do not eat for 10 to 12 hours before the test. Water is fine.' },
    { type: 'LAB_TEST' as const, name: 'Fasting blood glucose', code: 'FBG', price: 15_000, durationMinutes: 10, preparationInstructions: 'Do not eat for 8 hours before the test.' },
    { type: 'SCREENING_PACKAGE' as const, name: 'Basic health check', code: 'BHC', price: 90_000, durationMinutes: 30, preparationInstructions: 'Do not eat for 8 hours before the test.' },
    { type: 'IMAGING' as const, name: 'Chest X-ray', code: 'CXR', price: 60_000, durationMinutes: 20, preparationInstructions: null },
  ],
  /** At the centre: every day 08:00–12:00, every 30 minutes, 3 patients each. */
  centreTimes: { startTime: '08:00', endTime: '12:00', intervalMinutes: 30, capacity: 3 },
  /** Home collection: every day 08:00–12:00 and 14:00–18:00, two-hour windows, 2 visits each. */
  homeWindows: [
    { startTime: '08:00', endTime: '12:00', intervalMinutes: 120, capacity: 2 },
    { startTime: '14:00', endTime: '18:00', intervalMinutes: 120, capacity: 2 },
  ],
  days: 14,
};

export const SEED_DOCTOR = {
  fullName: 'Dr. Hana Tesfaye (Seed)',
  specialty: 'General practice',
  licenseNumber: 'STG/MD/183',
  roleTitle: 'Consultant',
  profile: {
    bio: 'General practitioner for adults and children. Seed doctor for testing; not a real person.',
    languages: ['Amharic', 'English'],
    yearsExperience: 9,
    consultationFeeInPerson: 50_000,
    consultationFeeTele: 30_000,
    acceptsTelemedicine: true,
  },
  /** In person at the hospital Monday to Saturday 09:00–12:00; by video every day 08:00–21:00. */
  rules: [
    { weekdays: [1, 2, 3, 4, 5, 6], startTime: '09:00', endTime: '12:00', slotDurationMinutes: 30, appointmentType: 'IN_PERSON' as const, atHospital: true },
    { weekdays: [0, 1, 2, 3, 4, 5, 6], startTime: '08:00', endTime: '21:00', slotDurationMinutes: 30, appointmentType: 'TELEMEDICINE' as const, atHospital: false },
  ],
};

export const HEALTHCARE_SEED_KEY = 'staging-seed-healthcare-v1';
