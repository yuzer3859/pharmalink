import { Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../../../shared/audit/audit.service';
import { ApiException } from '../../../shared/errors/api-exception';
import { ErrorCode } from '../../../shared/errors/error-codes';
import { PrismaService } from '../../../shared/prisma/prisma.service';
import {
  IDENTITY_ORGANIZATION_READ_PORT,
  type IIdentityOrganizationReadPort,
} from '../../identity/application/ports/inbound/identity-organization-read.port';
import { PROVIDER_FACILITY_PORT, type IProviderFacilityPort } from '../../provider-directory/application/ports/inbound/provider-facility.port';
import { LabEventType } from '../domain/diagnostics-rules';
import { LabResultsService } from './lab-results.service';
import { LabSlotsService } from './lab-slots.service';

export type HomeAction = 'assign' | 'en-route' | 'collected' | 'at-lab' | 'failed';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

/** Each step: the visit's status before and after, and the booking's when it moves too. */
const STEPS: Record<HomeAction, { from: string[]; to: string; booking?: { from: string; to: string } }> = {
  assign: { from: ['SCHEDULED', 'COLLECTOR_ASSIGNED'], to: 'COLLECTOR_ASSIGNED' },
  'en-route': { from: ['COLLECTOR_ASSIGNED'], to: 'EN_ROUTE' },
  collected: { from: ['EN_ROUTE'], to: 'COLLECTED', booking: { from: 'CONFIRMED', to: 'SAMPLE_COLLECTED' } },
  'at-lab': { from: ['COLLECTED'], to: 'DROPPED_AT_LAB', booking: { from: 'SAMPLE_COLLECTED', to: 'PROCESSING' } },
  failed: { from: ['COLLECTOR_ASSIGNED', 'EN_ROUTE'], to: 'FAILED', booking: { from: 'CONFIRMED', to: 'NO_SHOW' } },
};

/** A collector leaves for a visit at most this long before its window opens. */
const EN_ROUTE_LEAD_HOURS = 2;

/**
 * Work 174: home sample collection by the lab's own collectors (module-11 §6, the provider-staffed
 * model; platform dispatch through Module 08 stays for later). A booked home visit is SCHEDULED;
 * the lab assigns one of its own people as collector, who goes EN_ROUTE (the patient is told),
 * COLLECTED (the booking's sample is collected) and DROPPED_AT_LAB (the booking is PROCESSING),
 * or FAILED with a reason (the booking is a no-show and the patient is told). Each step is a
 * compare-and-set on the visit, with status history and audit. Results then follow as at the
 * centre.
 */
@Injectable()
export class HomeCollectionService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(PROVIDER_FACILITY_PORT) private readonly facilities: IProviderFacilityPort,
    @Inject(IDENTITY_ORGANIZATION_READ_PORT) private readonly accounts: IIdentityOrganizationReadPort,
    private readonly slots: LabSlotsService,
    private readonly results: LabResultsService,
    private readonly audit: AuditService,
  ) {}

  async step(userId: string, bookingId: string, action: HomeAction, input: { collectorUserId?: string; reason?: string } = {}) {
    const { lab, booking } = await this.results.labBooking(userId, bookingId);
    if (lab.status === 'SUSPENDED') throw new ApiException(ErrorCode.PROVIDER_SUSPENDED, 'This healthcare provider is suspended and cannot be changed.');
    const visit = await this.prisma.homeCollection.findUnique({ where: { bookingId: booking.id } });
    if (!visit) throw ApiException.businessRule('This booking is at the centre, not a home collection.', { code: 'NOT_HOME_COLLECTION' });
    const rule = STEPS[action];
    const bookingOk = rule.booking ? booking.status === rule.booking.from : booking.status === 'CONFIRMED';
    if (!rule.from.includes(visit.status) || !bookingOk) {
      throw new ApiException(ErrorCode.INVALID_APPOINTMENT_STATE, `A home collection that is ${visit.status.toLowerCase().replace(/_/g, ' ')} cannot be changed that way.`, { status: visit.status, bookingStatus: booking.status, action });
    }

    const why = input.reason?.trim() ?? '';
    if (action === 'failed' && (why.length < 3 || why.length > 500)) throw ApiException.validation('Give a reason of 3 to 500 characters.', { field: 'reason' });
    if (action === 'en-route' && Date.now() < visit.windowStart.getTime() - EN_ROUTE_LEAD_HOURS * HOUR) {
      throw ApiException.businessRule(`A collector sets off at most ${EN_ROUTE_LEAD_HOURS} hours before the visit.`, { code: 'TOO_EARLY' });
    }
    let collector = visit.collectorUserId;
    if (action === 'assign') {
      collector = input.collectorUserId ?? userId;
      const theirs = await this.facilities.callerFacility(collector);
      if (theirs?.providerId !== lab.providerId) throw ApiException.validation('The collector must be one of this lab’s people.', { field: 'collectorUserId' });
    }

    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const moved = await tx.homeCollection.updateMany({
        where: { id: visit.id, status: visit.status },
        data: {
          status: rule.to as never,
          ...(action === 'assign' ? { collectorUserId: collector } : {}),
          ...(action === 'collected' ? { collectedAt: now } : {}),
          ...(action === 'at-lab' ? { droppedAt: now } : {}),
          ...(action === 'failed' ? { failReason: why } : {}),
        },
      });
      if (moved.count !== 1) throw new ApiException(ErrorCode.INVALID_APPOINTMENT_STATE, 'This home collection changed just now.');
      if (rule.booking) {
        const updated = await tx.diagnosticBooking.updateMany({ where: { id: booking.id, status: rule.booking.from as never }, data: { status: rule.booking.to as never } });
        if (updated.count !== 1) throw new ApiException(ErrorCode.INVALID_APPOINTMENT_STATE, 'This lab booking changed just now.');
        if (action === 'collected') await tx.bookingItem.updateMany({ where: { bookingId: booking.id, itemStatus: 'PENDING' }, data: { itemStatus: 'COLLECTED' } });
        if (action === 'at-lab') await tx.bookingItem.updateMany({ where: { bookingId: booking.id, itemStatus: 'COLLECTED' }, data: { itemStatus: 'PROCESSING' } });
      }
      await tx.diagnosticStatusHistory.create({
        data: {
          bookingId: booking.id,
          fromStatus: rule.booking ? rule.booking.from : `HOME_${visit.status}`,
          toStatus: rule.booking ? rule.booking.to : `HOME_${rule.to}`,
          actorType: 'LAB',
          actorId: userId,
          reason: why || null,
        },
      });
      await this.audit.record(
        { actorUserId: userId, action: `LAB_HOME_${rule.to}`, resourceType: 'DiagnosticBooking', resourceId: booking.id, context: { from: visit.status, ...(collector ? { collectorUserId: collector } : {}), ...(why ? { reason: why } : {}) } },
        tx,
      );
      if (action === 'en-route') await this.results.announce(tx, LabEventType.CollectorEnRoute, booking, lab.displayName, 'LAB', null);
      if (action === 'failed') await this.results.announce(tx, LabEventType.HomeCollectionFailed, booking, lab.displayName, 'LAB', why);
    });
    return this.results.labView(booking.id);
  }

  /** The lab's home visits for a day (Addis Ababa), or only the caller's own; with where to go. */
  async visits(userId: string, input: { day?: Date; mine?: boolean }) {
    const lab = await this.slots.callerLab(userId, false);
    const from = input.day ?? new Date(Date.now() - 12 * HOUR);
    const to = new Date(from.getTime() + (input.day ? DAY : 36 * HOUR));
    const rows = await this.prisma.homeCollection.findMany({
      where: {
        windowStart: { gte: from, lt: to },
        booking: { providerId: lab.providerId, status: { notIn: ['CANCELLED'] } },
        ...(input.mine ? { collectorUserId: userId } : {}),
      },
      include: { booking: { include: { items: true } } },
      orderBy: { windowStart: 'asc' },
      take: 500,
    });
    const people = await this.accounts.accountsById([...new Set(rows.flatMap((r) => [r.booking.patientUserId, ...(r.collectorUserId ? [r.collectorUserId] : [])]))]);
    const who = (id: string | null) => (id ? (people.find((p) => p.userId === id) ?? null) : null);
    return rows.map((r) => ({
      bookingId: r.bookingId,
      bookingNumber: r.booking.bookingNumber,
      bookingStatus: r.booking.status,
      status: r.status,
      windowStart: r.windowStart,
      windowEnd: r.windowEnd,
      address: r.addressSnapshot,
      tests: r.booking.items.map((i) => ((i.serviceSnapshot ?? {}) as Record<string, unknown>).name).filter((n): n is string => typeof n === 'string'),
      notes: r.booking.notes,
      patient: { userId: r.booking.patientUserId, phone: who(r.booking.patientUserId)?.phone ?? null },
      collector: r.collectorUserId ? { userId: r.collectorUserId, email: who(r.collectorUserId)?.email ?? null, phone: who(r.collectorUserId)?.phone ?? null } : null,
      failReason: r.failReason,
    }));
  }
}
