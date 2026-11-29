import request from 'supertest';
import { randomUUID } from 'crypto';
import { auth, body, createUserWithRole, errorOf } from '../support/fixtures';
import { closeTestApp, createTestApp, TestContext } from '../support/test-app';
import { registeredProvider } from '../provider-directory/support';
import { registeredDoctor } from '../doctors/support';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const PDF = Buffer.from('%PDF-1.4\n% PharmaLink test discharge summary\n%%EOF\n');

/**
 * Work 179: the health-records vault — a timeline composed from appointments, consultation
 * summaries, e-prescriptions, lab results and the patient's own uploads; files through logged
 * links; time-boxed, revocable consent for a doctor, who reads only the shared types, every read
 * logged and shown to the patient; export and deletion requests.
 */
describe('Health records — timeline, uploads and consent (Work 179, e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await closeTestApp(ctx);
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const as = (token: string) => ({
    get: (path: string) => request(ctx.server).get(path).set(...auth(token)),
    post: (path: string, payload: object = {}) => request(ctx.server).post(path).set(...auth(token)).send(payload),
    patch: (path: string, payload: object) => request(ctx.server).patch(path).set(...auth(token)).send(payload),
    delete: (path: string) => request(ctx.server).delete(path).set(...auth(token)),
  });

  /** A patient who had a video consultation (ended, with notes and an e-prescription) and a lab result. */
  async function patientWithHistory() {
    const d = await registeredDoctor(ctx);
    const p = await registeredProvider(ctx, { admin: d.platformAdmin });
    await as(p.token).post('/provider/locations', { name: 'Main campus', city: 'Addis Ababa', lat: 9.0206, lng: 38.7469 }).expect(201);
    await as(p.token).post('/provider/doctors', { identifier: d.person.email }).expect(201);
    await as(d.token).patch('/doctor/profile', { acceptsTelemedicine: true, consultationFeeTele: 30000 }).expect(200);
    const startAt = new Date(Date.now() + 2 * DAY);
    const slot = await ctx.prisma.appointmentSlot.create({ data: { doctorId: d.doctorId, startAt, endAt: new Date(startAt.getTime() + 30 * MIN), appointmentType: 'TELEMEDICINE' } });
    const patient = await createUserWithRole(ctx, 'CUSTOMER');
    const me = as(patient.accessToken);
    const doc = as(d.token);
    const appointmentId = body(await me.post('/appointments', { slotId: slot.id, appointmentType: 'TELEMEDICINE' }).expect(201)).appointmentId as string;
    const sessionId = body(await me.post(`/consultations/appointments/${appointmentId}`).expect(200)).sessionId as string;
    const soon = new Date(Date.now() + 5 * MIN);
    await ctx.prisma.appointment.update({ where: { id: appointmentId }, data: { scheduledStart: soon, scheduledEnd: new Date(soon.getTime() + 30 * MIN) } });
    await doc.post(`/consultations/${sessionId}/start`).expect(200);
    await doc.post(`/consultations/${sessionId}/notes`, { diagnosis: 'Hypertension, stage 1', notes: 'Private: family history.', advice: 'Less salt; walk 30 minutes a day.' }).expect(201);
    const med = await ctx.prisma.product.create({ data: { type: 'MEDICINE', nameEn: 'Amlodipine 5mg', rxClassification: 'RX', status: 'ACTIVE' } });
    await doc.post(`/consultations/${sessionId}/e-prescriptions`, { items: [{ catalogProductId: med.id, quantity: 1, refills: 2, instructions: '1 tablet each morning' }] }).expect(201);
    await doc.post(`/consultations/${sessionId}/end`).expect(200);

    const booking = await ctx.prisma.diagnosticBooking.create({
      data: {
        bookingNumber: `LAB-T-${randomUUID().slice(0, 6)}`,
        patientUserId: patient.userId,
        providerId: p.providerId,
        fulfillmentMode: 'AT_CENTER',
        status: 'RESULT_READY',
        items: { create: [{ serviceOfferingId: randomUUID(), price: 40000, serviceSnapshot: { name: 'Lipid profile' } }] },
      },
      include: { items: true },
    });
    const result = await ctx.prisma.diagnosticResult.create({
      data: { bookingItemId: booking.items[0].id, status: 'READY', version: 1, issuedAt: new Date(Date.now() - DAY), analytes: { create: [{ analyteName: 'LDL', value: '160', unit: 'mg/dL', flag: 'HIGH' }] } },
    });
    return { d, doc, patient, me, sessionId, appointmentId, resultId: result.id };
  }

  async function upload(me: ReturnType<typeof as>) {
    const issued = body(await me.post('/records/uploads', { contentType: 'application/pdf', bytes: PDF.length }).expect(201)) as { storageRef: string; upload: { url: string } };
    await request(ctx.server).put(new URL(issued.upload.url).pathname).set('Content-Type', 'application/pdf').send(PDF).expect(200);
    return issued.storageRef;
  }

  it('composes the timeline from every source; uploads are added, opened through a logged link and removed', async () => {
    const h = await patientWithHistory();
    const ref = await upload(h.me);
    const doc = body(await h.me.post('/records/documents', { storageRef: ref, title: 'Discharge summary, St. Paul', occurredOn: '2026-10-01' }).expect(201));
    expect(doc).toMatchObject({ type: 'UPLOADED_DOC', hasFile: true, title: 'Discharge summary, St. Paul' });
    await h.me.post('/records/documents', { storageRef: ref, title: 'Again' }).expect(409);
    await h.me.post('/records/documents', { storageRef: `doc:health-record/${randomUUID()}/${randomUUID()}`, title: 'Not mine' }).expect(400);

    const items = body(await h.me.get('/records/timeline').expect(200)).items as Array<{ recordId: string; type: string; title: string; summary: string | null; details: Record<string, unknown> }>;
    expect(new Set(items.map((i) => i.type))).toEqual(new Set(['APPOINTMENT', 'CONSULT_NOTE', 'E_PRESCRIPTION', 'DIAGNOSTIC_RESULT', 'UPLOADED_DOC']));
    expect(items.find((i) => i.type === 'CONSULT_NOTE')).toMatchObject({ title: 'Dr. Selamawit Bekele', details: { diagnosis: 'Hypertension, stage 1', advice: 'Less salt; walk 30 minutes a day.' } });
    expect(JSON.stringify(items)).not.toContain('Private: family history');
    expect(items.find((i) => i.type === 'E_PRESCRIPTION')).toMatchObject({ summary: 'Amlodipine 5mg' });
    expect(items.find((i) => i.type === 'DIAGNOSTIC_RESULT')).toMatchObject({ recordId: `lab-result:${h.resultId}`, title: 'Lipid profile', summary: 'LDL 160 mg/dL' });
    // Newest first: the upload dated 1 Oct is last.
    expect(items.at(-1)?.type).toBe('UPLOADED_DOC');
    expect((body(await h.me.get('/records/timeline?type=DIAGNOSTIC_RESULT').expect(200)).items as unknown[]).length).toBe(1);

    const link = body(await h.me.post('/records/files/link', { recordId: doc.recordId }).expect(200));
    expect(link).toMatchObject({ contentType: 'application/pdf' });
    expect(await ctx.prisma.recordAccessLog.count({ where: { actorUserId: h.patient.userId, accessType: 'DOWNLOAD', outcome: 'ALLOW' } })).toBe(1);
    // The lab result has no file.
    await h.me.post('/records/files/link', { recordId: `lab-result:${h.resultId}` }).expect(404);

    const uploadId = (doc.recordId as string).split(':')[1];
    await h.me.delete(`/records/documents/${uploadId}`).expect(200);
    expect((body(await h.me.get('/records/timeline?type=UPLOADED_DOC').expect(200)).items as unknown[]).length).toBe(0);
    await h.me.post('/records/files/link', { recordId: doc.recordId }).expect(404);
    // Kept, tombstoned.
    expect(await ctx.prisma.healthRecord.findUniqueOrThrow({ where: { id: uploadId } })).toMatchObject({ deletedAt: expect.any(Date) });

    // Another patient sees none of it.
    const other = await createUserWithRole(ctx, 'CUSTOMER');
    expect(body(await as(other.accessToken).get('/records/timeline').expect(200)).items).toEqual([]);
  });

  it('a doctor reads only what a patient shares, while it is shared; every read is logged and shown', async () => {
    const h = await patientWithHistory();
    const ref = await upload(h.me);
    const doc = body(await h.me.post('/records/documents', { storageRef: ref, title: 'Old X-ray report' }).expect(201));
    const cardiologist = await registeredDoctor(ctx, { admin: h.d.platformAdmin, fullName: 'Dr. Abebe Kebede' });
    const them = as(cardiologist.token);

    // Not shared: refused, and the refusal is logged.
    const refused = await them.get(`/doctor/records/patients/${h.patient.userId}/timeline`);
    expect(refused.status).toBe(403);
    expect(errorOf(refused).code).toBe('RECORD_CONSENT_REQUIRED');
    expect(await ctx.prisma.recordAccessLog.count({ where: { actorUserId: cardiologist.person.userId, outcome: 'DENY' } })).toBe(1);
    // A patient cannot use the doctor route.
    await h.me.get(`/doctor/records/patients/${h.patient.userId}/timeline`).expect(403);

    await h.me.post('/records/consents', { doctorId: cardiologist.doctorId, recordTypes: ['DIAGNOSTIC_RESULT'], days: 0 }).expect(400);
    await h.me.post('/records/consents', { doctorId: randomUUID(), recordTypes: ['DIAGNOSTIC_RESULT'], days: 7 }).expect(404);
    const consent = body(await h.me.post('/records/consents', { doctorId: cardiologist.doctorId, recordTypes: ['DIAGNOSTIC_RESULT', 'CONSULT_NOTE'], days: 7 }).expect(201));
    expect(consent).toMatchObject({ status: 'ACTIVE', doctor: { fullName: 'Dr. Abebe Kebede' }, recordTypes: ['DIAGNOSTIC_RESULT', 'CONSULT_NOTE'] });

    expect(body(await them.get('/doctor/records/patients').expect(200)).items).toEqual([expect.objectContaining({ consentId: consent.consentId, patient: expect.objectContaining({ userId: h.patient.userId }) })]);
    const shared = body(await them.get(`/doctor/records/patients/${h.patient.userId}/timeline`).expect(200));
    expect(new Set((shared.items as Array<{ type: string }>).map((i) => i.type))).toEqual(new Set(['DIAGNOSTIC_RESULT', 'CONSULT_NOTE']));
    // Uploads were not shared.
    expect(errorOf(await them.post(`/doctor/records/patients/${h.patient.userId}/files/link`, { recordId: doc.recordId })).code).toBe('RECORD_CONSENT_REQUIRED');

    // Sharing again replaces the earlier grant, now with uploads.
    const wider = body(await h.me.post('/records/consents', { doctorId: cardiologist.doctorId, recordTypes: ['UPLOADED_DOC'], days: 3 }).expect(201));
    expect(body(await them.post(`/doctor/records/patients/${h.patient.userId}/files/link`, { recordId: doc.recordId }).expect(200))).toMatchObject({ contentType: 'application/pdf' });
    const mine = body(await h.me.get('/records/consents').expect(200)).items as Array<{ consentId: string; status: string }>;
    expect(mine.find((c) => c.consentId === consent.consentId)?.status).toBe('REVOKED');

    const log = body(await h.me.get('/records/access-log').expect(200)).items as Array<{ doctorName: string; accessType: string; outcome: string }>;
    expect(log.filter((l) => l.doctorName === 'Dr. Abebe Kebede').map((l) => `${l.accessType}:${l.outcome}`)).toEqual(expect.arrayContaining(['VIEW:DENY', 'VIEW:ALLOW', 'DOWNLOAD:DENY', 'DOWNLOAD:ALLOW']));

    // Revoked or expired: refused again.
    await h.me.post(`/records/consents/${wider.consentId}/revoke`).expect(200);
    await them.get(`/doctor/records/patients/${h.patient.userId}/timeline`).expect(403);
    const third = body(await h.me.post('/records/consents', { doctorId: cardiologist.doctorId, recordTypes: ['DIAGNOSTIC_RESULT'], days: 1 }).expect(201));
    await ctx.prisma.recordConsent.update({ where: { id: third.consentId as string }, data: { validUntil: new Date(Date.now() - MIN) } });
    await them.get(`/doctor/records/patients/${h.patient.userId}/timeline`).expect(403);
    expect((body(await h.me.get('/records/consents').expect(200)).items as Array<{ consentId: string; status: string }>).find((c) => c.consentId === third.consentId)?.status).toBe('EXPIRED');
  });

  it('keeps export and deletion requests, one open request of each kind', async () => {
    const patient = await createUserWithRole(ctx, 'CUSTOMER');
    const me = as(patient.accessToken);
    expect(body(await me.post('/records/data-requests', { type: 'EXPORT' }).expect(201))).toMatchObject({ type: 'EXPORT', status: 'PENDING' });
    await me.post('/records/data-requests', { type: 'EXPORT' }).expect(409);
    await me.post('/records/data-requests', { type: 'DELETE', note: 'Please delete my uploads' }).expect(201);
    await me.post('/records/data-requests', { type: 'OTHER' }).expect(400);
    expect((body(await me.get('/records/data-requests').expect(200)).items as unknown[]).length).toBe(2);
  });
});
