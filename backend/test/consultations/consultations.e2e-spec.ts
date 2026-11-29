import request from 'supertest';
import { randomUUID } from 'crypto';
import { auth, body, createUserWithRole, errorOf } from '../support/fixtures';
import { closeTestApp, createTestApp, TestContext } from '../support/test-app';
import { registeredProvider } from '../provider-directory/support';
import { registeredDoctor } from '../doctors/support';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

/**
 * Work 177: consultations for telemedicine appointments — only the appointment's patient and
 * doctor; the room opens 15 minutes before; chat with files through audited links; the doctor
 * starts (the appointment is IN_PROGRESS, the patient told) and ends (COMPLETED); notes are
 * versioned and the patient sees the latest diagnosis and advice after the end; video says it
 * is not available yet.
 */
describe('Consultations — telemedicine sessions and chat (Work 177, e2e)', () => {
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

  /** A doctor who sees patients by video, and a patient with a video appointment in two days. */
  async function videoAppointment() {
    const d = await registeredDoctor(ctx);
    const p = await registeredProvider(ctx, { admin: d.platformAdmin });
    await as(p.token).post('/provider/locations', { name: 'Main campus', city: 'Addis Ababa', lat: 9.0206, lng: 38.7469 }).expect(201);
    await as(p.token).post('/provider/doctors', { identifier: d.person.email }).expect(201);
    await as(d.token).patch('/doctor/profile', { acceptsTelemedicine: true, consultationFeeTele: 30000 }).expect(200);
    const startAt = new Date(Date.now() + 2 * DAY);
    const slot = await ctx.prisma.appointmentSlot.create({ data: { doctorId: d.doctorId, startAt, endAt: new Date(startAt.getTime() + 30 * MIN), appointmentType: 'TELEMEDICINE' } });
    const patient = await createUserWithRole(ctx, 'CUSTOMER');
    const appointment = body(await as(patient.accessToken).post('/appointments', { slotId: slot.id, appointmentType: 'TELEMEDICINE' }).expect(201));
    return { doctor: d, doc: as(d.token), patient, me: as(patient.accessToken), appointmentId: appointment.appointmentId as string, admin: d.platformAdmin };
  }

  /** Moves the appointment to start in a few minutes, so the room is open. */
  const startSoon = (appointmentId: string, minutes = 5) => {
    const start = new Date(Date.now() + minutes * MIN);
    return ctx.prisma.appointment.update({ where: { id: appointmentId }, data: { scheduledStart: start, scheduledEnd: new Date(start.getTime() + 30 * MIN) } });
  };

  it('opens one consultation per appointment, for its patient and its doctor only', async () => {
    const v = await videoAppointment();
    const mine = body(await v.me.post(`/consultations/appointments/${v.appointmentId}`).expect(200));
    expect(mine).toMatchObject({ appointmentId: v.appointmentId, status: 'SCHEDULED', role: 'PATIENT', canChat: false, canStart: false, video: { available: false }, summary: null, doctor: { fullName: 'Dr. Selamawit Bekele' } });
    expect(mine.notes).toBeUndefined();
    const theirs = body(await v.doc.post(`/consultations/appointments/${v.appointmentId}`).expect(200));
    expect(theirs).toMatchObject({ sessionId: mine.sessionId, role: 'DOCTOR', patient: { userId: v.patient.userId }, notes: [] });
    expect(await ctx.prisma.consultationSession.count({ where: { appointmentId: v.appointmentId } })).toBe(1);
    expect(await ctx.prisma.sessionParticipant.count({ where: { sessionId: mine.sessionId as string } })).toBe(2);

    const stranger = await createUserWithRole(ctx, 'CUSTOMER');
    await as(stranger.accessToken).post(`/consultations/appointments/${v.appointmentId}`).expect(404);
    await as(stranger.accessToken).get(`/consultations/${mine.sessionId}`).expect(404);
    await as(stranger.accessToken).get(`/consultations/${mine.sessionId}/messages`).expect(404);
    await v.me.get(`/consultations/${randomUUID()}`).expect(404);

    // Too early: the room opens 15 minutes before.
    const early = await v.me.post(`/consultations/${mine.sessionId}/messages`, { body: 'Hello' });
    expect(early.status).toBe(422);
    expect((early.body as { error: { details: { code: string } } }).error.details.code).toBe('NOT_OPEN_YET');
    await v.me.post(`/consultations/${mine.sessionId}/join`).expect(422);
  });

  it('runs a consultation: join, chat with a file, start, notes, end; the patient sees the advice', async () => {
    const v = await videoAppointment();
    const sessionId = body(await v.me.post(`/consultations/appointments/${v.appointmentId}`).expect(200)).sessionId as string;
    await startSoon(v.appointmentId);

    expect(body(await v.me.post(`/consultations/${sessionId}/join`).expect(200))).toMatchObject({ status: 'WAITING', canChat: true });
    await v.me.post(`/consultations/${sessionId}/start`).expect(403);
    const video = await v.me.post(`/consultations/${sessionId}/token`);
    expect(video.status).toBe(503);
    expect((video.body as { error: { details: { code: string } } }).error.details.code).toBe('VIDEO_UNAVAILABLE');

    // The patient shares a photo.
    const issued = body(await v.me.post(`/consultations/${sessionId}/attachments/uploads`, { contentType: 'image/png', bytes: PNG.length }).expect(201)) as { storageRef: string; upload: { url: string } };
    await request(ctx.server).put(new URL(issued.upload.url).pathname).set('Content-Type', 'image/png').send(PNG).expect(200);
    const photo = body(await v.me.post(`/consultations/${sessionId}/messages`, { body: 'This is the rash', attachmentRef: issued.storageRef }).expect(201));
    expect(photo).toMatchObject({ from: 'PATIENT', mine: true, hasAttachment: true });
    await v.me.post(`/consultations/${sessionId}/messages`, {}).expect(400);
    await v.me.post(`/consultations/${sessionId}/messages`, { attachmentRef: `doc:consult-chat/${randomUUID()}/${randomUUID()}` }).expect(400);

    const started = body(await v.doc.post(`/consultations/${sessionId}/start`).expect(200));
    expect(started).toMatchObject({ status: 'IN_PROGRESS', canEnd: true });
    expect((await ctx.prisma.appointment.findUniqueOrThrow({ where: { id: v.appointmentId } })).status).toBe('IN_PROGRESS');
    await ctx.drainOutbox();
    expect(await ctx.prisma.notification.count({ where: { templateCode: 'CONSULT_STARTED', channel: 'IN_APP', recipientUserId: v.patient.userId } })).toBe(1);

    const reply = body(await v.doc.post(`/consultations/${sessionId}/messages`, { body: 'I see. Any itching?' }).expect(201));
    const seen = body(await v.me.get(`/consultations/${sessionId}/messages`).expect(200)).items as Array<{ messageId: string; from: string; mine: boolean; body: string | null }>;
    expect(seen.map((m) => [m.from, m.mine, m.body])).toEqual([
      ['PATIENT', true, 'This is the rash'],
      ['DOCTOR', false, 'I see. Any itching?'],
    ]);
    const after = body(await v.me.get(`/consultations/${sessionId}/messages?after=${encodeURIComponent(String(photo.sentAt))}`).expect(200)).items as Array<{ messageId: string }>;
    expect(after.map((m) => m.messageId)).toEqual([reply.messageId]);

    // The doctor opens the photo through an audited link.
    const link = body(await v.doc.post(`/consultations/${sessionId}/messages/${photo.messageId}/attachment-link`).expect(200));
    expect(link).toMatchObject({ contentType: 'image/png' });
    expect(await ctx.prisma.auditLog.count({ where: { action: 'CONSULTATION_FILE_OPENED', resourceId: photo.messageId as string } })).toBe(1);
    await v.doc.post(`/consultations/${sessionId}/messages/${reply.messageId}/attachment-link`).expect(404);

    // Notes are versioned; the patient sees nothing before the end.
    await v.me.post(`/consultations/${sessionId}/notes`, { diagnosis: 'x' }).expect(403);
    await v.doc.post(`/consultations/${sessionId}/notes`, {}).expect(400);
    expect(body(await v.doc.post(`/consultations/${sessionId}/notes`, { diagnosis: 'Contact dermatitis', notes: 'Started after a new soap.', advice: 'Stop the soap; hydrocortisone cream twice a day.' }).expect(201)).version).toBe(1);
    expect(body(await v.me.get(`/consultations/${sessionId}`).expect(200)).summary).toBeNull();

    const ended = body(await v.doc.post(`/consultations/${sessionId}/end`).expect(200));
    expect(ended).toMatchObject({ status: 'ENDED', canChat: false });
    expect(typeof ended.durationSeconds).toBe('number');
    expect((await ctx.prisma.appointment.findUniqueOrThrow({ where: { id: v.appointmentId } })).status).toBe('COMPLETED');
    await v.me.post(`/consultations/${sessionId}/messages`, { body: 'Thanks' }).expect(409);

    // A correction after the end is a new version; the patient sees the latest diagnosis and advice, not the private notes.
    expect(body(await v.doc.post(`/consultations/${sessionId}/notes`, { diagnosis: 'Allergic contact dermatitis', advice: 'Stop the soap; hydrocortisone cream twice a day for 7 days.' }).expect(201)).version).toBe(2);
    const patientView = body(await v.me.get(`/consultations/${sessionId}`).expect(200));
    expect(patientView.summary).toEqual({ diagnosis: 'Allergic contact dermatitis', advice: 'Stop the soap; hydrocortisone cream twice a day for 7 days.', version: 2, updatedAt: expect.any(String) });
    expect(JSON.stringify(patientView)).not.toContain('new soap');
    const doctorView = body(await v.doc.get(`/consultations/${sessionId}`).expect(200));
    expect((doctorView.notes as Array<{ version: number }>).map((n) => n.version)).toEqual([1, 2]);
    expect(await ctx.prisma.consultationNote.findFirstOrThrow({ where: { sessionId, version: 2 } })).toMatchObject({ supersedesId: expect.any(String) });
    await ctx.drainOutbox();
    expect(await ctx.prisma.notification.count({ where: { templateCode: 'CONSULT_ENDED', channel: 'IN_APP', recipientUserId: v.patient.userId } })).toBe(1);
  });

  it('an in-person appointment has no consultation; a cancelled one closes it', async () => {
    const v = await videoAppointment();
    const sessionId = body(await v.me.post(`/consultations/appointments/${v.appointmentId}`).expect(200)).sessionId as string;
    await v.me.post(`/appointments/${v.appointmentId}/cancel`, { reason: 'Feeling better' }).expect(200);
    expect(body(await v.me.get(`/consultations/${sessionId}`).expect(200)).status).toBe('CANCELLED');
    await startSoon(v.appointmentId);
    expect(errorOf(await v.doc.post(`/consultations/${sessionId}/start`)).code).toBe('SESSION_NOT_ACTIVE');

    const inPerson = await ctx.prisma.appointment.update({ where: { id: v.appointmentId }, data: { appointmentType: 'IN_PERSON' } });
    const refused = await v.me.post(`/consultations/appointments/${inPerson.id}`);
    expect(refused.status).toBe(422);
    expect((refused.body as { error: { details: { code: string } } }).error.details.code).toBe('NOT_TELEMEDICINE');
  });
});
