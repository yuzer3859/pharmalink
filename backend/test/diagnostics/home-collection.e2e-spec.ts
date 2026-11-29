import request from 'supertest';
import { localDate } from '../../src/modules/doctors/domain/slot-generation';
import { auth, body, createUserWithRole, errorOf, uniquePhone } from '../support/fixtures';
import { closeTestApp, createTestApp, TestContext } from '../support/test-app';
import { registeredProvider } from '../provider-directory/support';

const DAY = 24 * 60 * 60 * 1000;
const BOLE = { lat: 9.0108, lng: 38.7613 };

/**
 * Work 174: home sample collection by the lab's own collectors. A lab opens home-collection
 * windows from a branch on the map; a patient books one with a saved address within reach, for
 * tests a collector can take; the lab assigns a collector, who sets off (the patient is told),
 * collects, and brings the sample to the lab (the booking is then PROCESSING), or records a
 * failed visit with a reason.
 */
describe('Diagnostics — home sample collection (Work 174, e2e)', () => {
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
  });
  const detailsOf = (res: request.Response) => (res.body as { error: { details?: Record<string, unknown> } }).error.details ?? {};

  async function lab() {
    const provider = await registeredProvider(ctx, { type: 'LAB', displayName: 'Bethel Medical Laboratory' });
    const portal = as(provider.token);
    const locationId = body(await portal.post('/provider/locations', { name: 'Bole branch', city: 'Addis Ababa', ...BOLE }).expect(201)).locationId as string;
    const cbc = body(await portal.post('/provider/services', { type: 'LAB_TEST', name: 'Complete blood count', price: 25000 }).expect(201)).serviceId as string;
    const xray = body(await portal.post('/provider/services', { type: 'IMAGING', name: 'Chest X-ray', price: 60000 }).expect(201)).serviceId as string;
    const day = localDate(new Date(Date.now() + 2 * DAY));
    const batch = { locationId, fromDate: day, toDate: day, weekdays: [0, 1, 2, 3, 4, 5, 6], startTime: '09:00', endTime: '11:00', intervalMinutes: 120, capacity: 1 };
    await portal.post('/provider/diagnostics/slots', { ...batch, mode: 'HOME_COLLECTION' }).expect(201);
    await portal.post('/provider/diagnostics/slots', batch).expect(201);
    return { ...provider, portal, locationId, cbc, xray };
  }

  async function patientAt(point: { lat: number | null; lng: number | null }) {
    const user = await createUserWithRole(ctx, 'CUSTOMER');
    const address = await ctx.prisma.address.create({
      data: { userId: user.userId, label: 'HOME', recipientName: 'Selam Bekele', recipientPhone: uniquePhone(), addressLine: 'Kazanchis, Bldg 4', landmark: 'Behind the post office', city: 'Addis Ababa', ...point },
    });
    return { ...user, me: as(user.accessToken), addressId: address.id };
  }

  async function homeSlot(providerId: string) {
    const items = body(await request(ctx.server).get(`/diagnostics/providers/${providerId}/slots?mode=HOME_COLLECTION`).expect(200)).items as Array<{ slotId: string; mode: string; startAt: string; endAt: string }>;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ mode: 'HOME_COLLECTION' });
    return items[0];
  }

  it('lists home windows apart from centre times and books one with an address in reach', async () => {
    const l = await lab();
    const centre = body(await request(ctx.server).get(`/diagnostics/providers/${l.providerId}/slots`).expect(200)).items as Array<{ mode: string }>;
    expect(centre.map((s) => s.mode)).toEqual(['AT_CENTER']);
    const slot = await homeSlot(l.providerId);
    const p = await patientAt({ lat: 9.01, lng: 38.76 });

    // A centre time cannot take an address, a home window needs one, and only tests a collector can take.
    const [centreSlot] = body(await request(ctx.server).get(`/diagnostics/providers/${l.providerId}/slots`).expect(200)).items as Array<{ slotId: string }>;
    expect(detailsOf(await p.me.post('/diagnostics/bookings', { providerId: l.providerId, serviceIds: [l.cbc], slotId: centreSlot.slotId, addressId: p.addressId }))).toMatchObject({ reason: 'MODE' });
    expect((await p.me.post('/diagnostics/bookings', { providerId: l.providerId, serviceIds: [l.cbc], slotId: slot.slotId })).status).toBe(400);
    expect(detailsOf(await p.me.post('/diagnostics/bookings', { providerId: l.providerId, serviceIds: [l.cbc, l.xray], slotId: slot.slotId, addressId: p.addressId }))).toMatchObject({ code: 'NOT_HOME_COLLECTABLE', services: ['Chest X-ray'] });

    const booked = body(await p.me.post('/diagnostics/bookings', { providerId: l.providerId, serviceIds: [l.cbc], slotId: slot.slotId, addressId: p.addressId }).expect(201));
    expect(booked).toMatchObject({
      fulfillmentMode: 'HOME_COLLECTION',
      status: 'CONFIRMED',
      payAt: 'COLLECTOR',
      canCancel: true,
      homeCollection: { status: 'SCHEDULED', windowStart: slot.startAt, windowEnd: slot.endAt, collectorUserId: null },
      homeAddress: { addressId: p.addressId, landmark: 'Behind the post office' },
    });
    // The window is now full.
    expect((body(await request(ctx.server).get(`/diagnostics/providers/${l.providerId}/slots?mode=HOME_COLLECTION`).expect(200)).items as unknown[]).length).toBe(0);

    // A later edit of the saved address does not move the visit.
    await ctx.prisma.address.update({ where: { id: p.addressId }, data: { landmark: 'Moved' } });
    const listed = body(await l.portal.get('/provider/diagnostics/bookings').expect(200)).items as Array<{ bookingId: string; homeAddress: { landmark: string } }>;
    expect(listed.find((b) => b.bookingId === booked.bookingId)?.homeAddress.landmark).toBe('Behind the post office');
  });

  it('refuses addresses that are not on the map, too far, or someone else’s', async () => {
    const l = await lab();
    const slot = await homeSlot(l.providerId);
    const unmapped = await patientAt({ lat: null, lng: null });
    expect(detailsOf(await unmapped.me.post('/diagnostics/bookings', { providerId: l.providerId, serviceIds: [l.cbc], slotId: slot.slotId, addressId: unmapped.addressId }))).toMatchObject({ code: 'ADDRESS_NOT_ON_MAP' });
    const far = await patientAt({ lat: 8.54, lng: 39.27 }); // Adama, about 75 km away
    const tooFar = await far.me.post('/diagnostics/bookings', { providerId: l.providerId, serviceIds: [l.cbc], slotId: slot.slotId, addressId: far.addressId });
    expect(tooFar.status).toBe(422);
    expect(detailsOf(tooFar)).toMatchObject({ code: 'OUTSIDE_HOME_AREA' });
    const other = await patientAt({ lat: 9.01, lng: 38.76 });
    await far.me.post('/diagnostics/bookings', { providerId: l.providerId, serviceIds: [l.cbc], slotId: slot.slotId, addressId: other.addressId }).expect(404);
  });

  it('the collector is assigned, sets off, collects and brings the sample in; results follow', async () => {
    const l = await lab();
    const slot = await homeSlot(l.providerId);
    const p = await patientAt({ lat: 9.01, lng: 38.76 });
    const bookingId = body(await p.me.post('/diagnostics/bookings', { providerId: l.providerId, serviceIds: [l.cbc], slotId: slot.slotId, addressId: p.addressId }).expect(201)).bookingId as string;
    const home = (step: string, payload: object = {}) => l.portal.post(`/provider/diagnostics/bookings/${bookingId}/home/${step}`, payload);

    // Centre steps do not apply; steps go in order.
    expect(detailsOf(await l.portal.post(`/provider/diagnostics/bookings/${bookingId}/check-in`))).toMatchObject({ code: 'HOME_COLLECTION' });
    expect(errorOf(await home('en-route')).code).toBe('INVALID_APPOINTMENT_STATE');

    // Only one of this lab's people can collect.
    const otherLab = await registeredProvider(ctx, { type: 'LAB', displayName: 'Other Lab' });
    await home('assign', { collectorUserId: otherLab.facilityAdmin.userId }).expect(400);
    expect(body(await home('assign').expect(200)).homeCollection).toMatchObject({ status: 'COLLECTOR_ASSIGNED', collectorUserId: l.facilityAdmin.userId });

    expect(detailsOf(await home('en-route'))).toMatchObject({ code: 'TOO_EARLY' });
    const soon = new Date(Date.now() + 30 * 60_000);
    await ctx.prisma.homeCollection.update({ where: { bookingId }, data: { windowStart: soon } });
    await ctx.prisma.diagnosticBooking.update({ where: { id: bookingId }, data: { scheduledAt: soon } });

    const mine = body(await l.portal.get('/provider/diagnostics/home-visits?mine=true').expect(200)).items as Array<Record<string, unknown>>;
    expect(mine).toEqual([expect.objectContaining({ bookingId, status: 'COLLECTOR_ASSIGNED', tests: ['Complete blood count'], address: expect.objectContaining({ landmark: 'Behind the post office' }) })]);

    expect(body(await home('en-route').expect(200))).toMatchObject({ homeCollection: { status: 'EN_ROUTE' } });
    // Once the collector has set off, the patient can no longer cancel.
    expect(body(await p.me.get(`/diagnostics/bookings/${bookingId}`).expect(200)).canCancel).toBe(false);
    await ctx.drainOutbox();
    const note = await ctx.prisma.notification.findFirst({ where: { templateCode: 'LAB_COLLECTOR_EN_ROUTE', channel: 'IN_APP', recipientUserId: p.userId } });
    expect(note?.renderedTitle).toBe('Your sample collector is on the way');

    const collected = body(await home('collected').expect(200));
    expect(collected).toMatchObject({ status: 'SAMPLE_COLLECTED', homeCollection: { status: 'COLLECTED' } });
    const atLab = body(await home('at-lab').expect(200));
    expect(atLab).toMatchObject({ status: 'PROCESSING', homeCollection: { status: 'DROPPED_AT_LAB' } });
    expect((atLab.items as Array<{ status: string }>)[0].status).toBe('PROCESSING');
    await home('at-lab').expect(409);

    const itemId = (atLab.items as Array<{ itemId: string }>)[0].itemId;
    const issued = body(await l.portal.post(`/provider/diagnostics/bookings/${bookingId}/items/${itemId}/result`, { analytes: [{ name: 'Haemoglobin', value: '13.1', unit: 'g/dL' }] }).expect(201));
    expect(issued).toMatchObject({ booking: { status: 'RESULT_READY' } });
    expect(await ctx.prisma.auditLog.count({ where: { resourceId: bookingId, action: { startsWith: 'LAB_HOME_' } } })).toBe(4);
  });

  it('a failed visit is a no-show with a reason, and the patient is told', async () => {
    const l = await lab();
    const slot = await homeSlot(l.providerId);
    const p = await patientAt({ lat: 9.01, lng: 38.76 });
    const bookingId = body(await p.me.post('/diagnostics/bookings', { providerId: l.providerId, serviceIds: [l.cbc], slotId: slot.slotId, addressId: p.addressId }).expect(201)).bookingId as string;
    const home = (step: string, payload: object = {}) => l.portal.post(`/provider/diagnostics/bookings/${bookingId}/home/${step}`, payload);
    await home('failed', { reason: 'Nobody home' }).expect(409);
    await home('assign').expect(200);
    await home('failed', { reason: 'no' }).expect(400);
    const failed = body(await home('failed', { reason: 'Nobody answered the door or the phone' }).expect(200));
    expect(failed).toMatchObject({ status: 'NO_SHOW', homeCollection: { status: 'FAILED', failReason: 'Nobody answered the door or the phone' } });
    await ctx.drainOutbox();
    const note = await ctx.prisma.notification.findFirst({ where: { templateCode: 'LAB_HOME_COLLECTION_FAILED', channel: 'IN_APP', recipientUserId: p.userId } });
    expect(note?.renderedBody).toMatch(/Nobody answered the door or the phone\. Please book again\./);
  });

  it('a patient cancels a scheduled visit and the window opens again', async () => {
    const l = await lab();
    const slot = await homeSlot(l.providerId);
    const p = await patientAt({ lat: 9.01, lng: 38.76 });
    const bookingId = body(await p.me.post('/diagnostics/bookings', { providerId: l.providerId, serviceIds: [l.cbc], slotId: slot.slotId, addressId: p.addressId }).expect(201)).bookingId as string;
    expect(body(await p.me.post(`/diagnostics/bookings/${bookingId}/cancel`, {}).expect(200)).status).toBe('CANCELLED');
    await homeSlot(l.providerId);
    // A cancelled visit drops off the collectors' list and takes no more steps.
    expect(body(await l.portal.get(`/provider/diagnostics/home-visits?date=${localDate(new Date(slot.startAt))}`).expect(200)).items).toEqual([]);
    expect(errorOf(await l.portal.post(`/provider/diagnostics/bookings/${bookingId}/home/assign`)).code).toBe('INVALID_APPOINTMENT_STATE');

    // A centre booking has no home steps.
    const [centreSlot] = body(await request(ctx.server).get(`/diagnostics/providers/${l.providerId}/slots`).expect(200)).items as Array<{ slotId: string }>;
    const atCentre = body(await p.me.post('/diagnostics/bookings', { providerId: l.providerId, serviceIds: [l.cbc], slotId: centreSlot.slotId }).expect(201)).bookingId as string;
    expect(detailsOf(await l.portal.post(`/provider/diagnostics/bookings/${atCentre}/home/assign`))).toMatchObject({ code: 'NOT_HOME_COLLECTION' });
  });
});
