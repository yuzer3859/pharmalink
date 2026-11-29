import request from 'supertest';
import { randomUUID } from 'crypto';
import { CHECK_RX_GATE_PORT, type ICheckRxGatePort } from '../../src/modules/prescription-matching/application/ports/inbound/check-rx-gate.port';
import { auth, body, createUserWithRole, errorOf } from '../support/fixtures';
import { closeTestApp, createTestApp, TestContext } from '../support/test-app';
import { registeredProvider } from '../provider-directory/support';
import { registeredDoctor } from '../doctors/support';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

/**
 * Work 178: a doctor's e-prescription in a consultation is registered in Module 05 as an
 * APPROVED, doctor-issued prescription, with no file and no pharmacist review, so the Rx gate at
 * checkout passes for those medicines; only the consultation's verified doctor, during it or up
 * to 7 days after; the patient is told and sees it in the consultation and their prescriptions.
 */
describe('Consultations — e-prescriptions into Module 05 (Work 178, e2e)', () => {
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
  });

  const product = (nameEn: string, rx: 'RX' | 'OTC' = 'RX') => ctx.prisma.product.create({ data: { type: 'MEDICINE', nameEn, genericName: nameEn, rxClassification: rx, status: 'ACTIVE' } });

  /** A started video consultation. */
  async function inConsultation() {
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
    return { d, doc, patient, me, sessionId };
  }

  const gate = () => ctx.app.get<ICheckRxGatePort>(CHECK_RX_GATE_PORT, { strict: false });

  it('issues an e-prescription that is an APPROVED prescription; the Rx gate passes for it', async () => {
    const c = await inConsultation();
    const amox = await product('Amoxicillin 500mg capsules');
    const other = await product('Ciprofloxacin 500mg');
    expect((await gate().check({ customerUserId: c.patient.userId, items: [{ catalogProductId: amox.id, quantity: 2 }] })).allowed).toBe(false);

    const view = body(await c.doc.get(`/consultations/${c.sessionId}`).expect(200));
    expect(view).toMatchObject({ canPrescribe: true, ePrescriptions: [] });
    const issued = body(
      await c.doc
        .post(`/consultations/${c.sessionId}/e-prescriptions`, { items: [{ catalogProductId: amox.id, quantity: 2, refills: 1, instructions: '1 capsule three times a day for 7 days' }], validDays: 14 })
        .expect(201),
    );
    expect(issued).toMatchObject({
      prescriptionId: expect.any(String),
      items: [{ catalogProductId: amox.id, productName: 'Amoxicillin 500mg capsules', quantity: 2, refills: 1, instructions: '1 capsule three times a day for 7 days' }],
    });
    expect(new Date(issued.validUntil as string).getTime()).toBeGreaterThan(Date.now() + 13 * DAY);

    const rx = await ctx.prisma.prescription.findUniqueOrThrow({ where: { id: issued.prescriptionId as string }, include: { lines: true } });
    expect(rx).toMatchObject({ customerUserId: c.patient.userId, status: 'APPROVED', fileRef: null, issuedByDoctorId: c.d.doctorId, doctorName: 'Dr. Selamawit Bekele', verifiedByUserId: c.d.person.userId });
    expect(rx.lines).toEqual([expect.objectContaining({ catalogProductId: amox.id, prescribedQuantity: 2, refillsAllowed: 1, remainingDispensable: 4, isSingleUse: false })]);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'PRESCRIPTION_DOCTOR_ISSUED', resourceId: rx.id } })).toBe(1);

    // The usual gate now passes for that medicine, not for another.
    expect(await gate().check({ customerUserId: c.patient.userId, items: [{ catalogProductId: amox.id, quantity: 2 }] })).toMatchObject({ allowed: true });
    expect((await gate().check({ customerUserId: c.patient.userId, items: [{ catalogProductId: other.id, quantity: 1 }] })).allowed).toBe(false);

    // The patient is told and sees it in the consultation and their prescriptions.
    await ctx.drainOutbox();
    expect(await ctx.prisma.notification.count({ where: { templateCode: 'E_PRESCRIPTION_ISSUED', channel: 'IN_APP', recipientUserId: c.patient.userId } })).toBe(1);
    const patientView = body(await c.me.get(`/consultations/${c.sessionId}`).expect(200));
    expect(patientView).toMatchObject({ canPrescribe: false, ePrescriptions: [expect.objectContaining({ prescriptionId: rx.id })] });
    expect(JSON.stringify(body(await c.me.get('/prescriptions').expect(200)))).toContain(rx.id);
  });

  it('only the consultation’s verified doctor, while it is open, for medicines in the catalogue', async () => {
    const c = await inConsultation();
    const amox = await product('Amoxicillin 500mg capsules');
    const item = { catalogProductId: amox.id, quantity: 1, instructions: 'Once a day' };
    await c.me.post(`/consultations/${c.sessionId}/e-prescriptions`, { items: [item] }).expect(403);
    await c.doc.post(`/consultations/${c.sessionId}/e-prescriptions`, { items: [] }).expect(400);
    await c.doc.post(`/consultations/${c.sessionId}/e-prescriptions`, { items: [{ ...item, quantity: 0 }] }).expect(400);
    await c.doc.post(`/consultations/${c.sessionId}/e-prescriptions`, { items: [item, item] }).expect(400);
    await c.doc.post(`/consultations/${c.sessionId}/e-prescriptions`, { items: [{ ...item, catalogProductId: randomUUID() }] }).expect(404);
    const draft = await ctx.prisma.product.create({ data: { type: 'MEDICINE', nameEn: 'Not yet listed', rxClassification: 'RX' } });
    await c.doc.post(`/consultations/${c.sessionId}/e-prescriptions`, { items: [{ ...item, catalogProductId: draft.id }] }).expect(404);
    expect(await ctx.prisma.prescription.count({ where: { customerUserId: c.patient.userId } })).toBe(0);

    // An expired licence stops it.
    await ctx.prisma.doctorProfile.update({ where: { id: c.d.doctorId }, data: { licenseExpiresAt: new Date(Date.now() - DAY) } });
    expect(errorOf(await c.doc.post(`/consultations/${c.sessionId}/e-prescriptions`, { items: [item] })).code).toBe('DOCTOR_NOT_VERIFIED');
    await ctx.prisma.doctorProfile.update({ where: { id: c.d.doctorId }, data: { licenseExpiresAt: new Date(Date.now() + 365 * DAY) } });

    // After the end, for 7 days.
    await c.doc.post(`/consultations/${c.sessionId}/end`).expect(200);
    await c.doc.post(`/consultations/${c.sessionId}/e-prescriptions`, { items: [item] }).expect(201);
    await ctx.prisma.consultationSession.update({ where: { id: c.sessionId }, data: { endedAt: new Date(Date.now() - 8 * DAY) } });
    expect(errorOf(await c.doc.post(`/consultations/${c.sessionId}/e-prescriptions`, { items: [item] })).code).toBe('SESSION_NOT_ACTIVE');
  });
});
