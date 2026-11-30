import { randomUUID } from 'crypto';
import { CreateDriverProfileCommand } from '../../src/modules/delivery/application/commands/create-driver-profile.command';
import { DeclineJobOfferCommand } from '../../src/modules/delivery/application/commands/decline-job-offer.command';
import { DispatchDeliveryJobCommand, DispatchOutcome, MAX_OFFERS_PER_DRIVER } from '../../src/modules/delivery/application/commands/dispatch-delivery-job.command';
import { ManageDriverShiftCommand } from '../../src/modules/delivery/application/commands/manage-driver-shift.command';
import { SetDriverAvailabilityCommand } from '../../src/modules/delivery/application/commands/set-driver-availability.command';
import { UpdateDriverLocationCommand } from '../../src/modules/delivery/application/commands/update-driver-location.command';
import { DriverRenotifyService } from '../../src/modules/delivery/application/services/driver-renotify.service';
import { DeliveryJobStatus, DriverAvailability, JobOfferStatus } from '../../src/modules/delivery/domain/enums';
import { VehicleType } from '../../src/modules/delivery/domain/value-objects/vehicle.vo';
import { OfferExpirySweeper } from '../../src/modules/delivery/infrastructure/scheduling/offer-expiry.sweeper';
import { uniquePhone } from '../support/fixtures';
import { closeTestApp, createTestApp, TestContext } from '../support/test-app';

/**
 * Work 187: an offer nobody answered is not the end of it. Owner, 2026-11-30: orders were ready
 * but drivers saw nothing — two 30-second offers had expired before anyone opened the driver app,
 * and each driver was then left out for good. Now the next driver is still tried first, then a
 * driver may be offered the job again, up to three times per round; a decline is final for the
 * round. The pharmacy's "Notify drivers" starts a new round (at most once a minute).
 */
describe('Delivery — offering a ready order again, and Notify drivers (Work 187, e2e)', () => {
  let ctx: TestContext;
  let dispatch: DispatchDeliveryJobCommand;
  let decline: DeclineJobOfferCommand;
  let sweeper: OfferExpirySweeper;
  let renotify: DriverRenotifyService;

  const PICKUP = { lat: 9.03, lng: 38.74 };

  beforeAll(async () => {
    ctx = await createTestApp();
    dispatch = ctx.app.get(DispatchDeliveryJobCommand);
    decline = ctx.app.get(DeclineJobOfferCommand);
    sweeper = ctx.app.get(OfferExpirySweeper);
    renotify = ctx.app.get(DriverRenotifyService);
  });

  afterAll(async () => {
    await closeTestApp(ctx);
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  async function seedJob() {
    const order = await ctx.prisma.order.create({
      data: { orderNumber: `ORD-${randomUUID()}`, customerUserId: randomUUID(), status: 'READY', subtotal: 20_000, grandTotal: 20_000, currency: 'ETB', idempotencyKey: `checkout-${randomUUID()}` },
    });
    const job = await ctx.prisma.deliveryJob.create({
      data: { orderId: order.id, fulfillmentId: randomUUID(), pharmacyId: randomUUID(), branchId: randomUUID(), pickupLat: PICKUP.lat, pickupLng: PICKUP.lng, status: DeliveryJobStatus.CREATED },
    });
    return { jobId: job.id, orderId: order.id };
  }

  async function seedDriver() {
    const user = await ctx.prisma.user.create({ data: { primaryRole: 'DRIVER', status: 'ACTIVE', phone: uniquePhone() } });
    await ctx.prisma.verificationRequest.create({ data: { userId: user.id, type: 'DRIVER_DOCS', status: 'APPROVED', reviewedAt: new Date() } });
    const { profile } = await ctx.app.get(CreateDriverProfileCommand).execute({ userId: user.id, vehicleType: VehicleType.Motorcycle, plateNumber: `AA-${Math.floor(Math.random() * 99_999)}`, serviceArea: null, maxConcurrent: null });
    await ctx.app.get(ManageDriverShiftCommand).start({ userId: user.id });
    await ctx.app.get(SetDriverAvailabilityCommand).execute({ userId: user.id, availability: DriverAvailability.ONLINE });
    await ctx.app.get(UpdateDriverLocationCommand).execute({ userId: user.id, lat: PICKUP.lat, lng: PICKUP.lng });
    return { userId: user.id, profileId: profile.id };
  }

  /** Lets the live offer lapse unanswered (its window moved into the past), then sweeps. */
  async function letLapse(jobId: string) {
    const live = await ctx.prisma.jobOffer.findFirstOrThrow({ where: { jobId, status: JobOfferStatus.OFFERED } });
    const past = Date.now() - 120_000;
    await ctx.prisma.jobOffer.update({ where: { id: live.id }, data: { offeredAt: new Date(past), expiresAt: new Date(past + 30_000) } });
    await sweeper.run();
  }

  const offersTo = (jobId: string) => ctx.prisma.jobOffer.findMany({ where: { jobId }, orderBy: { round: 'asc' } });

  it('tries the next driver first, then offers again, up to three times each', async () => {
    const { jobId } = await seedJob();
    const a = await seedDriver();
    const b = await seedDriver();
    expect((await dispatch.execute({ jobId })).outcome).toBe(DispatchOutcome.Offered);
    for (let i = 0; i < 2 * MAX_OFFERS_PER_DRIVER; i++) await letLapse(jobId);

    const offers = await offersTo(jobId);
    expect(offers).toHaveLength(2 * MAX_OFFERS_PER_DRIVER);
    // Never the same driver twice in a row while another can be asked.
    for (let i = 1; i < offers.length; i++) expect(offers[i].driverId).not.toBe(offers[i - 1].driverId);
    for (const driver of [a, b]) expect(offers.filter((o) => o.driverId === driver.profileId)).toHaveLength(MAX_OFFERS_PER_DRIVER);
    // The round is used up: nobody is offered it now, and the job waits (it is not failed).
    expect(await ctx.prisma.jobOffer.count({ where: { jobId, status: JobOfferStatus.OFFERED } })).toBe(0);
    expect((await dispatch.execute({ jobId })).outcome).toBe(DispatchOutcome.NoCandidate);
    expect((await ctx.prisma.deliveryJob.findUniqueOrThrow({ where: { id: jobId } })).status).toBe(DeliveryJobStatus.OFFERED);
  });

  it('never offers the job again to a driver who declined it in the round', async () => {
    const { jobId } = await seedJob();
    const only = await seedDriver();
    await dispatch.execute({ jobId });
    await decline.execute({ userId: only.userId, jobId, reason: 'Too far' });
    expect(await ctx.prisma.jobOffer.count({ where: { jobId, status: JobOfferStatus.OFFERED } })).toBe(0);
    expect((await dispatch.execute({ jobId })).outcome).toBe(DispatchOutcome.NoCandidate);
  });

  it('Notify drivers starts a new round, at most once a minute, only while the order waits for a driver', async () => {
    const { jobId, orderId } = await seedJob();
    const only = await seedDriver();
    await dispatch.execute({ jobId });
    await decline.execute({ userId: only.userId, jobId });
    for (let i = 0; i < MAX_OFFERS_PER_DRIVER; i++) await letLapse(jobId).catch(() => undefined);
    const actor = randomUUID();

    // The declined driver is asked again in the new round.
    const first = await renotify.notifyDrivers({ orderId, actorUserId: actor });
    expect(first.outcome).toBe('OFFERED');
    const live = await ctx.prisma.jobOffer.findFirstOrThrow({ where: { jobId, status: JobOfferStatus.OFFERED } });
    expect(live.driverId).toBe(only.profileId);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'DELIVERY_DRIVERS_RENOTIFIED', resourceId: jobId } })).toBe(1);

    await expect(renotify.notifyDrivers({ orderId, actorUserId: actor })).rejects.toMatchObject({ details: expect.objectContaining({ code: 'NOTIFIED_RECENTLY' }) });

    // A minute later, with the offer still live, the round restarts and the live offer stays.
    await ctx.prisma.deliveryJob.update({ where: { id: jobId }, data: { dispatchWaveStartedAt: new Date(Date.now() - 61_000) } });
    expect((await renotify.notifyDrivers({ orderId, actorUserId: actor })).outcome).toBe('ALREADY_OFFERED');

    // Once a driver has it, there is nothing to notify.
    await ctx.prisma.deliveryJob.update({ where: { id: jobId }, data: { status: DeliveryJobStatus.ASSIGNED, dispatchWaveStartedAt: new Date(Date.now() - 61_000) } });
    await expect(renotify.notifyDrivers({ orderId, actorUserId: actor })).rejects.toMatchObject({ details: expect.objectContaining({ code: 'NOT_WAITING_FOR_DRIVER' }) });
  });
});
