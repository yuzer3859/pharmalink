import request from 'supertest';
import { auth, body, createUserWithRole, errorOf } from '../support/fixtures';
import { closeTestApp, createTestApp, TestContext } from '../support/test-app';
import { registeredProvider } from '../provider-directory/support';
import { registeredDoctor } from './support';

const MIN = 60_000;

/**
 * Work 185: a doctor's open times are only those a patient can still book. Booking refuses a time
 * that starts within the lead time (30 minutes), so the list and "next available" leave it out,
 * instead of offering a time that is then refused.
 */
describe('Doctors — open times respect the booking lead time (Work 185, e2e)', () => {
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
    post: (path: string, payload: object = {}) => request(ctx.server).post(path).set(...auth(token)).send(payload),
    patch: (path: string, payload: object) => request(ctx.server).patch(path).set(...auth(token)).send(payload),
  });

  it('leaves out times inside the lead time, and books the first one it shows', async () => {
    const d = await registeredDoctor(ctx);
    const p = await registeredProvider(ctx, { admin: d.platformAdmin });
    await as(p.token).post('/provider/locations', { name: 'Main campus', city: 'Addis Ababa', lat: 9.0206, lng: 38.7469 }).expect(201);
    await as(p.token).post('/provider/doctors', { identifier: d.person.email }).expect(201);
    await as(d.token).patch('/doctor/profile', { acceptsTelemedicine: true, consultationFeeTele: 30000 }).expect(200);
    const at = (minutes: number) => new Date(Date.now() + minutes * MIN);
    const tooSoon = await ctx.prisma.appointmentSlot.create({ data: { doctorId: d.doctorId, startAt: at(10), endAt: at(40), appointmentType: 'TELEMEDICINE' } });
    const bookable = await ctx.prisma.appointmentSlot.create({ data: { doctorId: d.doctorId, startAt: at(45), endAt: at(75), appointmentType: 'TELEMEDICINE' } });

    const listed = (body(await request(ctx.server).get(`/doctors/${d.doctorId}/slots?type=TELEMEDICINE`).expect(200)).items as Array<{ slotId: string }>).map((s) => s.slotId);
    expect(listed).toEqual([bookable.id]);

    const patient = await createUserWithRole(ctx, 'CUSTOMER');
    const refused = await as(patient.accessToken).post('/appointments', { slotId: tooSoon.id, appointmentType: 'TELEMEDICINE' });
    expect(errorOf(refused).code).toBe('SLOT_UNAVAILABLE');
    expect((refused.body as { error: { details: { reason: string } } }).error.details.reason).toBe('TOO_SOON');
    expect(body(await as(patient.accessToken).post('/appointments', { slotId: listed[0], appointmentType: 'TELEMEDICINE' }).expect(201))).toMatchObject({ status: 'CONFIRMED' });
  });
});
