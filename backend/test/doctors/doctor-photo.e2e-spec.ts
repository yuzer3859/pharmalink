import request from 'supertest';
import { randomUUID } from 'crypto';
import { auth, body } from '../support/fixtures';
import { closeTestApp, createTestApp, TestContext } from '../support/test-app';
import { registeredProvider } from '../provider-directory/support';
import { registeredDoctor } from './support';

// A tiny but real PNG (1×1).
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

/**
 * Work 189: a doctor's photo — uploaded from the doctor portal (JPEG or PNG, up to 5 MB, a signed
 * upload under the doctor), shown wherever the doctor appears (`photoPath`), served by redirect to
 * a short-lived link, and removable.
 */
describe('Doctors — profile photo (Work 189, e2e)', () => {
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
    put: (path: string, payload: object) => request(ctx.server).put(path).set(...auth(token)).send(payload),
    patch: (path: string, payload: object) => request(ctx.server).patch(path).set(...auth(token)).send(payload),
    del: (path: string) => request(ctx.server).delete(path).set(...auth(token)),
  });

  /** A listed doctor (practising at an active hospital). */
  async function listedDoctor() {
    const d = await registeredDoctor(ctx);
    const p = await registeredProvider(ctx, { admin: d.platformAdmin });
    await as(p.token).post('/provider/locations', { name: 'Main campus', city: 'Addis Ababa', lat: 9.0206, lng: 38.7469 }).expect(201);
    await as(p.token).post('/provider/doctors', { identifier: d.person.email }).expect(201);
    return d;
  }

  it('uploads, shows and serves a photo; removes it', async () => {
    const d = await listedDoctor();
    const me = as(d.token);
    expect(body(await request(ctx.server).get(`/doctors/${d.doctorId}`).expect(200)).photoPath).toBeNull();
    await request(ctx.server).get(`/doctors/${d.doctorId}/photo`).expect(404);

    await me.post('/doctor/profile/photo/uploads', { contentType: 'application/pdf', bytes: 10 }).expect(400);
    await me.post('/doctor/profile/photo/uploads', { contentType: 'image/png', bytes: 6 * 1024 * 1024 }).expect(400);
    const issued = body(await me.post('/doctor/profile/photo/uploads', { contentType: 'image/png', bytes: PNG.length }).expect(201)) as { storageRef: string; upload: { url: string } };
    await me.put('/doctor/profile/photo', { storageRef: issued.storageRef }).expect(409);
    await request(ctx.server).put(new URL(issued.upload.url).pathname).set('Content-Type', 'image/png').send(PNG).expect(200);
    await me.put('/doctor/profile/photo', { storageRef: `doc:doctor-photo/${randomUUID()}/${randomUUID()}` }).expect(400);
    expect(body(await me.put('/doctor/profile/photo', { storageRef: issued.storageRef }).expect(200))).toEqual({ photoPath: `/doctors/${d.doctorId}/photo` });

    expect(body(await request(ctx.server).get(`/doctors/${d.doctorId}`).expect(200)).photoPath).toBe(`/doctors/${d.doctorId}/photo`);
    const served = await request(ctx.server).get(`/doctors/${d.doctorId}/photo`).expect(302);
    expect(served.headers.location).toEqual(expect.any(String));
    expect(await ctx.prisma.auditLog.count({ where: { action: 'DOCTOR_PHOTO_SET', resourceId: d.doctorId } })).toBe(1);

    // Search shows it too, once the profile change is projected.
    await ctx.drainOutbox();
    const hits = body(await request(ctx.server).get('/search/doctors?q=selamawit').expect(200)).items as Array<{ doctorId: string; photoPath: string | null }>;
    expect(hits.find((h) => h.doctorId === d.doctorId)?.photoPath).toBe(`/doctors/${d.doctorId}/photo`);

    expect(body(await me.del('/doctor/profile/photo').expect(200))).toEqual({ photoPath: null });
    await request(ctx.server).get(`/doctors/${d.doctorId}/photo`).expect(404);
  });

  it('serves no photo of a doctor patients cannot see', async () => {
    const d = await registeredDoctor(ctx);
    const issued = body(await as(d.token).post('/doctor/profile/photo/uploads', { contentType: 'image/png', bytes: PNG.length }).expect(201)) as { storageRef: string; upload: { url: string } };
    await request(ctx.server).put(new URL(issued.upload.url).pathname).set('Content-Type', 'image/png').send(PNG).expect(200);
    await as(d.token).put('/doctor/profile/photo', { storageRef: issued.storageRef }).expect(200);
    await ctx.prisma.doctorProfile.update({ where: { id: d.doctorId }, data: { status: 'SUSPENDED' } });
    await request(ctx.server).get(`/doctors/${d.doctorId}/photo`).expect(404);
  });
});
