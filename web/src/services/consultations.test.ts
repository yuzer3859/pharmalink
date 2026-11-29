import { describe, expect, it, vi } from 'vitest';
import { ApiError } from './apiClient';
import type { SessionRequest } from './auth.service';
import { chatFileProblem, consultationErrorMessage, createConsultationsService, emptyLine, prescriptionProblem, type MedicineHit } from './consultations.service';
import { pageFor } from '@/routes/pageRegistry';
import { DoctorConsultationsPage } from '@/features/doctor-portal/DoctorConsultationsPage';
import { DoctorSharedRecordsPage } from '@/features/doctor-portal/DoctorSharedRecordsPage';

const SESSION = '11111111-1111-4111-8111-111111111111';
const APPOINTMENT = '22222222-2222-4222-8222-222222222222';
const PATIENT = '33333333-3333-4333-8333-333333333333';
const amox: MedicineHit = { id: '44444444-4444-4444-8444-444444444444', nameEn: 'Amoxicillin 500mg', genericName: 'Amoxicillin', rxClassification: 'RX' };

describe('consultations in the doctor portal (Work 180)', () => {
  it('says what an e-prescription is missing', () => {
    expect(prescriptionProblem([])).toMatch(/at least one/);
    expect(prescriptionProblem([emptyLine()])).toMatch(/Choose the medicine on line 1/);
    const line = { medicine: amox, quantity: '2', refills: '1', instructions: '1 capsule three times a day' };
    expect(prescriptionProblem([line])).toBeNull();
    expect(prescriptionProblem([line, line])).toMatch(/appears twice/);
    expect(prescriptionProblem([{ ...line, quantity: '0' }])).toMatch(/1 to 100/);
    expect(prescriptionProblem([{ ...line, refills: '6' }])).toMatch(/0 to 5/);
    expect(prescriptionProblem([{ ...line, instructions: ' ' }])).toMatch(/how to take it/);
  });

  it('checks chat files and explains refusals', () => {
    expect(chatFileProblem({ type: 'image/png', size: 100 })).toBeNull();
    expect(chatFileProblem({ type: 'text/html', size: 100 })).toMatch(/PDF, JPEG or PNG/);
    expect(chatFileProblem({ type: 'application/pdf', size: 11 * 1024 * 1024 })).toMatch(/10 MB/);
    expect(consultationErrorMessage(new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'x', { code: 'NOT_OPEN_YET' }), 'f')).toMatch(/15 minutes before/);
    expect(consultationErrorMessage(new ApiError(503, 'DEPENDENCY_UNAVAILABLE', 'x', { code: 'VIDEO_UNAVAILABLE' }), 'f')).toMatch(/Use the chat/);
    expect(consultationErrorMessage(new ApiError(403, 'DOCTOR_NOT_VERIFIED', 'x'), 'f')).toMatch(/licence/);
    expect(consultationErrorMessage(new Error('x'), 'fallback')).toBe('fallback');
  });

  it('calls the consultation and records API', async () => {
    const request = vi.fn(async () => ({ items: [] })) as unknown as SessionRequest;
    const s = createConsultationsService(request);
    await s.open(APPOINTMENT);
    expect(request).toHaveBeenLastCalledWith(`/consultations/appointments/${APPOINTMENT}`, { method: 'POST', body: {} });
    await s.start(SESSION);
    expect(request).toHaveBeenLastCalledWith(`/consultations/${SESSION}/start`, { method: 'POST', body: {} });
    await s.send(SESSION, { body: '  Any itching?  ' });
    expect(request).toHaveBeenLastCalledWith(`/consultations/${SESSION}/messages`, { method: 'POST', body: { body: 'Any itching?' } });
    await s.saveNotes(SESSION, { diagnosis: ' Dermatitis ', notes: '', advice: 'Stop the soap' });
    expect(request).toHaveBeenLastCalledWith(`/consultations/${SESSION}/notes`, { method: 'POST', body: { diagnosis: 'Dermatitis', notes: undefined, advice: 'Stop the soap' } });
    await s.prescribe(SESSION, [{ medicine: amox, quantity: '2', refills: '1', instructions: ' 1 capsule three times a day ' }], 14);
    expect(request).toHaveBeenLastCalledWith(`/consultations/${SESSION}/e-prescriptions`, {
      method: 'POST',
      body: { items: [{ catalogProductId: amox.id, quantity: 2, refills: 1, instructions: '1 capsule three times a day' }], validDays: 14 },
    });
    await s.searchMedicines(' amox ');
    expect(request).toHaveBeenLastCalledWith('/catalog/products?q=amox&type=MEDICINE&size=10', { method: 'GET' });
    expect(await s.searchMedicines('a')).toEqual([]);
    await s.patientTimeline(PATIENT);
    expect(request).toHaveBeenLastCalledWith(`/doctor/records/patients/${PATIENT}/timeline`, { method: 'GET' });
    await s.patientFileLink(PATIENT, `upload:${SESSION}`);
    expect(request).toHaveBeenLastCalledWith(`/doctor/records/patients/${PATIENT}/files/link`, { method: 'POST', body: { recordId: `upload:${SESSION}` } });
  });

  it('uploads a chat file to the signed address', async () => {
    const request = vi.fn(async () => ({ storageRef: 'doc:consult-chat/s/1', upload: { url: 'https://files.test/put', method: 'PUT', headers: {} } })) as unknown as SessionRequest;
    const put = vi.fn(async () => ({ ok: true }) as Response);
    const file = { name: 'rash.png', type: 'image/png', size: 2048 } as unknown as File;
    expect(await createConsultationsService(request).uploadFile(SESSION, file, put as unknown as typeof fetch)).toBe('doc:consult-chat/s/1');
    expect(request).toHaveBeenCalledWith(`/consultations/${SESSION}/attachments/uploads`, { method: 'POST', body: { contentType: 'image/png', bytes: 2048 } });
    await expect(createConsultationsService(request).uploadFile(SESSION, { name: 'x.html', type: 'text/html', size: 1 } as unknown as File, put as unknown as typeof fetch)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('adds Consultations and Shared records to the doctor portal', () => {
    expect(pageFor('doctor', 'consultations')).toBe(DoctorConsultationsPage);
    expect(pageFor('doctor', 'records')).toBe(DoctorSharedRecordsPage);
  });
});
