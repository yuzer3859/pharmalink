import { Inject, Injectable } from '@nestjs/common';
import { ApiException } from '../../../../shared/errors/api-exception';
import { DRIVER_RENOTIFY_PORT, type DriverRenotifyResult, type IDriverRenotifyPort } from '../../../delivery/application/ports/inbound/driver-renotify.port';
import { OrdersErrors } from '../../domain/errors';
import { FulfillmentStatus } from '../../domain/enums';
import { FULFILLMENT_REPOSITORY, IFulfillmentRepository } from '../../domain/repositories/fulfillment.repository';
import { IIdentityPort, IDENTITY_PORT } from '../ports/outbound/identity.port';
import { IPharmacyPort, PHARMACY_PORT } from '../ports/outbound/pharmacy.port';
import { assertFulfillmentOrgScope } from '../support/assert-fulfillment-org-scope';

/**
 * Work 187: the pharmacy's "Notify drivers" on an order that is ready for pickup and still has no
 * driver. Only someone who fulfils orders at the order's own pharmacy (`assertFulfillmentOrgScope`,
 * another pharmacy's order reads as not found), only while the order is READY; Module 08 starts a
 * new round of offers and dispatches at once (`IDriverRenotifyPort`).
 */
@Injectable()
export class NotifyDriversCommand {
  constructor(
    @Inject(FULFILLMENT_REPOSITORY) private readonly fulfillments: IFulfillmentRepository,
    @Inject(IDENTITY_PORT) private readonly identity: IIdentityPort,
    @Inject(PHARMACY_PORT) private readonly pharmacies: IPharmacyPort,
    @Inject(DRIVER_RENOTIFY_PORT) private readonly drivers: IDriverRenotifyPort,
  ) {}

  async execute(input: { fulfillmentId: string; actorUserId: string }): Promise<DriverRenotifyResult> {
    const fulfillment = await this.fulfillments.findById(input.fulfillmentId);
    if (!fulfillment) throw OrdersErrors.notFound('Fulfillment not found.');
    await assertFulfillmentOrgScope(this.identity, this.pharmacies, input.actorUserId, fulfillment.pharmacyId);
    if (fulfillment.status !== FulfillmentStatus.READY) {
      throw ApiException.businessRule('Drivers can be notified once the order is ready for pickup.', { code: 'NOT_READY', status: fulfillment.status });
    }
    return this.drivers.notifyDrivers({ orderId: fulfillment.orderId, actorUserId: input.actorUserId });
  }
}
