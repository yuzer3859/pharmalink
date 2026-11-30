import { Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../../../../shared/audit/audit.service';
import { ApiException } from '../../../../shared/errors/api-exception';
import { PrismaService } from '../../../../shared/prisma/prisma.service';
import { DeliveryJobStatus } from '../../domain/enums';
import { IJobOfferRepository, JOB_OFFER_REPOSITORY } from '../../domain/repositories/job-offer.repository';
import { DispatchDeliveryJobCommand, DispatchOutcome } from '../commands/dispatch-delivery-job.command';
import type { DriverRenotifyResult, IDriverRenotifyPort } from '../ports/inbound/driver-renotify.port';

/** A pharmacy may ask again this long after its last "Notify drivers". */
export const RENOTIFY_COOLDOWN_SECONDS = 60;

const WAITING: readonly DeliveryJobStatus[] = [DeliveryJobStatus.CREATED, DeliveryJobStatus.OFFERED, DeliveryJobStatus.REASSIGNING];

/** Work 187: "Notify drivers" (see the port). */
@Injectable()
export class DriverRenotifyService implements IDriverRenotifyPort {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(JOB_OFFER_REPOSITORY) private readonly offers: IJobOfferRepository,
    private readonly dispatch: DispatchDeliveryJobCommand,
    private readonly audit: AuditService,
  ) {}

  async notifyDrivers(input: { orderId: string; actorUserId: string }): Promise<DriverRenotifyResult> {
    const job = await this.prisma.deliveryJob.findFirst({
      where: { orderId: input.orderId, status: { in: [...WAITING] } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, dispatchWaveStartedAt: true },
    });
    if (!job) throw ApiException.businessRule('This order is not waiting for a driver.', { code: 'NOT_WAITING_FOR_DRIVER' });

    const now = new Date();
    if (job.dispatchWaveStartedAt) {
      const nextAllowedAt = new Date(job.dispatchWaveStartedAt.getTime() + RENOTIFY_COOLDOWN_SECONDS * 1000);
      if (nextAllowedAt > now) {
        throw ApiException.businessRule('Drivers were notified less than a minute ago. Try again shortly.', { code: 'NOTIFIED_RECENTLY', nextAllowedAt: nextAllowedAt.toISOString() });
      }
    }
    await this.offers.startDispatchWave(job.id, now);
    await this.audit.record({ actorUserId: input.actorUserId, action: 'DELIVERY_DRIVERS_RENOTIFIED', resourceType: 'DeliveryJob', resourceId: job.id, context: { orderId: input.orderId } });
    const result = await this.dispatch.execute({ jobId: job.id, actorUserId: input.actorUserId });
    const outcome = result.outcome === DispatchOutcome.Offered ? 'OFFERED' : result.outcome === DispatchOutcome.AlreadyOffered ? 'ALREADY_OFFERED' : 'NO_DRIVER';
    return { outcome, nextAllowedAt: new Date(now.getTime() + RENOTIFY_COOLDOWN_SECONDS * 1000) };
  }
}
