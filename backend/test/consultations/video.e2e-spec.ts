import request from 'supertest';
import { VIDEO_SETTINGS } from '../../src/modules/consultations/domain/video-settings';
import { auth, body, createUserWithRole } from '../support/fixtures';
import { closeTestApp, createTestApp, TestContext } from '../support/test-app';
import { registeredProvider } from '../provider-directory/support';
import { registeredDoctor } from '../doctors/support';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

/**
 * Work 191: with VIDEO_PROVIDER=jitsi, each consultation has one unguessable Jitsi Meet room,
 * given to its patient and doctor while the room is open, opened with their name; every join is
 * audited. (Without a provider it stays chat only — covered in consultations.e2e-spec.ts.)
 */
describe('Consultations — video through Jitsi Meet (Work 191, e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp([{ provide: VIDEO_SETTINGS, useValue: { provider: 'jitsi', jitsiBaseUrl: 'https://meet.example.org' } }]);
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

  it('gives the patient and the doctor the same room while it is open, and records each join', async () => {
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
    const session = body(await me.post(`/consultations/appointments/${appointmentId}`).expect(200));
    expect(session.video).toEqual({ available: true, provider: 'jitsi' });

    // Not before the room opens.
    expect((await me.post(`/consultations/${session.sessionId}/token`)).status).toBe(422);

    const soon = new Date(Date.now() + 5 * MIN);
    await ctx.prisma.appointment.update({ where: { id: appointmentId }, data: { scheduledStart: soon, scheduledEnd: new Date(soon.getTime() + 30 * MIN) } });
    const mine = body(await me.post(`/consultations/${session.sessionId}/token`).expect(200));
    const theirs = body(await doc.post(`/consultations/${session.sessionId}/token`).expect(200));
    expect(mine.provider).toBe('jitsi');
    expect(mine.room).toMatch(/^PharmaLink-[0-9a-f]{24}$/);
    expect(theirs.room).toBe(mine.room);
    expect(mine.url).toMatch(new RegExp(`^https://meet\\.example\\.org/${mine.room}#`));
    expect(decodeURIComponent(theirs.url as string)).toContain('Dr. Selamawit Bekele');
    expect(await ctx.prisma.auditLog.count({ where: { action: 'CONSULTATION_VIDEO_JOINED', resourceId: session.sessionId as string } })).toBe(2);

    // Nobody else gets the room.
    const stranger = await createUserWithRole(ctx, 'CUSTOMER');
    await as(stranger.accessToken).post(`/consultations/${session.sessionId}/token`).expect(404);

    // Not after it ends.
    await doc.post(`/consultations/${session.sessionId}/start`).expect(200);
    await doc.post(`/consultations/${session.sessionId}/end`).expect(200);
    expect((await me.post(`/consultations/${session.sessionId}/token`)).status).toBe(409);
  });
});
