import { OrderDeliveryProgressService } from './application/services/order-delivery-progress.service';
import { DeliveryProgressHandler } from './interface/events/delivery-progress.handler';
import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { PharmacyInventoryModule } from '../pharmacy-inventory/pharmacy-inventory.module';
import { PaymentModule } from '../payment/payment.module';
import { DeliveryModule } from '../delivery/delivery.module';
import { PrescriptionMatchingModule } from '../prescription-matching/prescription-matching.module';
import { AcceptFulfillmentCommand } from './application/commands/accept-fulfillment.command';
import { AddCartItemCommand } from './application/commands/add-cart-item.command';
import { CancelOrderCommand } from './application/commands/cancel-order.command';
import { PayOrderCommand } from './application/commands/pay-order.command';
import { ReviewOrderPrescriptionCommand } from './application/commands/review-order-prescription.command';
import { RxRequestCommands } from './application/commands/rx-request.commands';
import { PaperPrescriptionCommand } from './application/commands/paper-prescription.command';
import { ORDER_PAPER_REPOSITORY } from './domain/repositories/order-paper.repository';
import { PrismaOrderPaperRepository } from './infrastructure/persistence/prisma-order-paper.repository';
import { RxRequestQuoteCommands } from './application/commands/rx-request-quote.commands';
import { RxRequestQueries } from './application/queries/rx-request.queries';
import { RX_REQUEST_PHARMACIES_PORT } from './application/ports/outbound/rx-request-pharmacies.port';
import { RX_REQUEST_REPOSITORY } from './domain/repositories/rx-request.repository';
import { PrismaRxRequestRepository } from './infrastructure/persistence/prisma-rx-request.repository';
import { PrismaRxRequestPharmaciesAdapter } from './infrastructure/persistence/prisma-rx-request-pharmacies.adapter';
import { RxRequestExpirySweeper } from './infrastructure/scheduling/rx-request-expiry.sweeper';
import { PharmacyRxRequestsController, RxRequestsController } from './interface/controllers/rx-requests.controller';
import { CheckoutCommand } from './application/commands/checkout.command';
import { ClearCartCommand } from './application/commands/clear-cart.command';
import { QuoteCheckoutCommand } from './application/commands/quote-checkout.command';
import { ValidateCartCommand } from './application/commands/validate-cart.command';
import { DeclineFulfillmentCommand } from './application/commands/decline-fulfillment.command';
import { MarkReadyCommand } from './application/commands/mark-ready.command';
import { NotifyDriversCommand } from './application/commands/notify-drivers.command';
import { PrepareFulfillmentCommand } from './application/commands/prepare-fulfillment.command';
import { RemoveCartItemCommand } from './application/commands/remove-cart-item.command';
import { UpdateCartItemQuantityCommand } from './application/commands/update-cart-item-quantity.command';
import { ADDRESS_PORT } from './application/ports/outbound/address.port';
import { CATALOG_PORT } from './application/ports/outbound/catalog.port';
import { IDENTITY_PORT } from './application/ports/outbound/identity.port';
import { PHARMACY_PORT } from './application/ports/outbound/pharmacy.port';
import { UNIT_OF_WORK } from './application/ports/unit-of-work.port';
import { GetActiveCartQuery } from './application/queries/get-active-cart.query';
import { GetOrderInvoiceQuery } from './application/queries/get-order-invoice.query';
import { GetOrderQuery } from './application/queries/get-order.query';
import { ListOrdersQuery } from './application/queries/list-orders.query';
import { GetPharmacyOrderQuery, ListPharmacyOrdersQuery } from './application/queries/list-pharmacy-orders.query';
import { PHARMACY_ORDER_VIEW_READ_PORT } from './application/ports/inbound/pharmacy-order-view-read.port';
import { PrismaPharmacyOrderViewReadAdapter } from './infrastructure/persistence/prisma-pharmacy-order-view-read.adapter';
import { GetPharmacyDashboardQuery, PHARMACY_DASHBOARD_READ_PORT } from './application/queries/get-pharmacy-dashboard.query';
import { PrismaPharmacyDashboardReadAdapter } from './infrastructure/persistence/prisma-pharmacy-dashboard-read.adapter';
import { PharmacyDashboardController } from './interface/controllers/pharmacy-dashboard.controller';
import { CART_REPOSITORY } from './domain/repositories/cart.repository';
import { FULFILLMENT_REPOSITORY } from './domain/repositories/fulfillment.repository';
import { ORDER_REPOSITORY } from './domain/repositories/order.repository';
import { AddressPortAdapter } from './infrastructure/address/address-port.adapter';
import { CatalogPortAdapter } from './infrastructure/catalog/catalog-port.adapter';
import { IdentityPortAdapter } from './infrastructure/identity/identity-port.adapter';
import { PharmacyPortAdapter } from './infrastructure/pharmacy/pharmacy-port.adapter';
import { PrismaCartRepository } from './infrastructure/persistence/prisma-cart.repository';
import { PrismaFulfillmentRepository } from './infrastructure/persistence/prisma-fulfillment.repository';
import { PrismaOrderRepository } from './infrastructure/persistence/prisma-order.repository';
import { ORDER_ANALYTICS_READ_PORT } from './application/ports/inbound/order-analytics-read.port';
import { ORDER_OPERATIONS_READ_PORT } from './application/ports/inbound/order-operations-read.port';
import { ORDER_OWNERSHIP_READ_PORT } from './application/ports/inbound/order-ownership-read.port';
import { ORDER_REVIEW_ELIGIBILITY_PORT } from './application/ports/inbound/order-review-eligibility.port';
import { PrismaOrderReviewEligibilityAdapter } from './infrastructure/persistence/prisma-order-review-eligibility.adapter';
import { PrismaOrderOwnershipReadAdapter } from './infrastructure/persistence/prisma-order-ownership-read.adapter';
import { PrismaOrderOperationsReadAdapter } from './infrastructure/persistence/prisma-order-operations-read.adapter';
import { ORDER_BACKLOG_SUMMARY_READ_PORT } from './application/ports/inbound/order-backlog-summary-read.port';
import { PrismaOrderBacklogSummaryReadAdapter } from './infrastructure/persistence/prisma-order-backlog-summary-read.adapter';
import { FULFILLMENT_DELIVERY_JOB_LINK_REPOSITORY } from './domain/repositories/fulfillment-delivery-job-link.repository';
import { PrismaFulfillmentDeliveryJobLinkRepository } from './infrastructure/persistence/prisma-fulfillment-delivery-job-link.repository';
import { DeliveryJobCreatedHandler } from './interface/events/delivery-job-created.handler';
import { DELIVERY_JOB_REFERENCE_CANDIDATE_REPOSITORY } from './domain/repositories/delivery-job-reference-candidate.repository';
import { PrismaDeliveryJobReferenceCandidateRepository } from './infrastructure/persistence/prisma-delivery-job-reference-candidate.repository';
import { DeliveryJobReferenceReconciler } from './infrastructure/scheduling/delivery-job-reference.reconciler';
import { OrderCancellationReconciler } from './infrastructure/scheduling/order-cancellation.reconciler';
import { DeclineConfirmationReconciler } from './infrastructure/scheduling/decline-confirmation.reconciler';
import { DECLINE_RECOVERY_REPOSITORY } from './domain/repositories/decline-recovery.repository';
import { PrismaDeclineRecoveryRepository } from './infrastructure/persistence/prisma-decline-recovery.repository';
import { DECLINE_RECOVERY_READ_PORT } from './application/ports/inbound/decline-recovery-read.port';
import { DeclineRecoveryReadService } from './application/services/decline-recovery-read.service';
import { ORDER_CANCELLATION_OPERATIONS_READ_PORT } from './application/ports/inbound/order-cancellation-operations-read.port';
import { PrismaOrderCancellationOperationsReadAdapter } from './infrastructure/persistence/prisma-order-cancellation-operations-read.adapter';
import { OrderCancellationWorkflow } from './application/services/order-cancellation.workflow';
import { PrepaidPaymentService } from './application/services/prepaid-payment.service';
import { PaymentOutcomeHandler } from './interface/events/payment-outcome.handler';
import { UnpaidOrderReconciler } from './infrastructure/scheduling/unpaid-order.reconciler';
import { PrepaidCaptureService } from './application/services/prepaid-capture.service';
import { OrderReadyCaptureHandler } from './interface/events/order-ready-capture.handler';
import { PaymentCaptureReconciler } from './infrastructure/scheduling/payment-capture.reconciler';
import { ORDER_CANCELLATION_REQUEST_REPOSITORY } from './domain/repositories/order-cancellation-request.repository';
import { PrismaOrderCancellationRequestRepository } from './infrastructure/persistence/prisma-order-cancellation-request.repository';
import { FULFILLMENT_OPERATIONS_READ_PORT } from './application/ports/inbound/fulfillment-operations-read.port';
import { PrismaFulfillmentOperationsReadAdapter } from './infrastructure/persistence/prisma-fulfillment-operations-read.adapter';
import { ORDER_RECIPIENT_READ_PORT } from './application/ports/inbound/order-recipient-read.port';
import { PrismaOrderAnalyticsReadAdapter } from './infrastructure/persistence/prisma-order-analytics-read.adapter';
import { PrismaOrderRecipientReadAdapter } from './infrastructure/persistence/prisma-order-recipient-read.adapter';
import { PrismaUnitOfWork } from './infrastructure/persistence/prisma-unit-of-work';
import { CartController } from './interface/controllers/cart.controller';
import { CheckoutController } from './interface/controllers/checkout.controller';
import { OrdersController } from './interface/controllers/orders.controller';
import { PharmacyOrdersController } from './interface/controllers/pharmacy-orders.controller';

/**
 * Cart, Checkout & Orders composition root (`06-orders-spec.md` §11, §14 step 8). No new
 * `APP_GUARD`s — `JwtAuthGuard`/`PermissionsGuard` are already global from `IdentityModule`;
 * `AuditService`/`OutboxService`/`CONFIG_PORT` come from the `@Global()` `SharedModule`, so none
 * are re-provided here, exactly like every other feature module.
 *
 * Imports `PrescriptionMatchingModule` for the three inbound ports it exports and this module's
 * commands inject directly (`CHECK_RX_GATE_PORT` for the checkout Rx gate, and `MATCHING_PORT` for checkout
 * matching), and `PharmacyInventoryModule` for `INVENTORY_PORT` (reservation release on cancel and
 * on checkout compensation). Both are direct in-process DI dependencies, never HTTP calls
 * (ADR-002 / module-05 §10.4).
 *
 * Routes registered here cover §9.1 (cart), §9.2 (checkout), §9.3 (orders) and §9.4 (pharmacy
 * fulfillment). §9.4's org scoping runs through `IPharmacyPort`, which resolves a
 * `Fulfillment.pharmacyId` (a `Pharmacy.id`) to its owning `Organization.id` — the id space
 * `user_roles.organizationId` and therefore `IIdentityPort` actually speak in.
 *
 * Deliberately absent:
 *  - `POST /cart/validate` and `POST /checkout/quote` (§9.1/§9.2) — no command exists for either,
 *    and `/cart/validate` additionally depends on `PRICE_CHANGED`, which §10 defers.
 *  - every `/admin/orders/*` route (§0.2, out of Slice 1).
 */
@Module({
  // `PaymentModule` exports `COUPON_PORT` (ADR-002's inbound-port shape). It imports nothing from
  // here — its own `IOrderPort` adapter reads `orders` through Prisma — so there is no cycle.
  // `ScheduleModule.forRoot()` activates the reference reconciler's `@Cron` (Work 45), registered here
  // rather than relied upon from another module's registration, as `DeliveryModule` does for its own.
  imports: [PrescriptionMatchingModule, PharmacyInventoryModule, PaymentModule, DeliveryModule, ScheduleModule.forRoot()],
  controllers: [
    CartController,
    CheckoutController,
    OrdersController,
    PharmacyOrdersController,
    PharmacyDashboardController,
    // Work 134: prescription requests offered to nearby pharmacies.
    RxRequestsController,
    PharmacyRxRequestsController,
  ],
  providers: [
    // Repositories
    { provide: CART_REPOSITORY, useClass: PrismaCartRepository },
    { provide: ORDER_REPOSITORY, useClass: PrismaOrderRepository },
    // Inbound read contract for Module 16's operational dashboard (module-16 Work 08): order and
    // fulfillment counts by status, aggregated in PostgreSQL.
    { provide: ORDER_ANALYTICS_READ_PORT, useClass: PrismaOrderAnalyticsReadAdapter },
    // Inbound read contract for Module 13's order lifecycle notifications (module-13 Work 02): an
    // order's `customerUserId`, nothing else.
    { provide: ORDER_RECIPIENT_READ_PORT, useClass: PrismaOrderRecipientReadAdapter },
    // Inbound read contract for Module 16's order operations view (module-16 Work 35): orders,
    // paged and filtered, and one order with its fulfillments — no customer data, no write. These
    // read ports (with Work 41's below) are the only things this module exports.
    { provide: ORDER_OPERATIONS_READ_PORT, useClass: PrismaOrderOperationsReadAdapter },
    // Work 86: dispute intake checks that the order is the complainant's.
    { provide: ORDER_OWNERSHIP_READ_PORT, useClass: PrismaOrderOwnershipReadAdapter },
    // Work 91 — Module 15's verified-review gate.
    { provide: ORDER_REVIEW_ELIGIBILITY_PORT, useClass: PrismaOrderReviewEligibilityAdapter },
    // Module 16 Work 41 — order backlog summary: counts and timestamps from one SQL statement, terminal
    // set from `OrderStatusPolicy.isTerminal`. No order, customer or amount crosses it.
    { provide: ORDER_BACKLOG_SUMMARY_READ_PORT, useClass: PrismaOrderBacklogSummaryReadAdapter },
    // Module 16 Work 46 — fulfillment operations: fulfillments listed and read with explicit fields.
    { provide: FULFILLMENT_OPERATIONS_READ_PORT, useClass: PrismaFulfillmentOperationsReadAdapter },
    { provide: PHARMACY_ORDER_VIEW_READ_PORT, useClass: PrismaPharmacyOrderViewReadAdapter },
    // Work 115: the pharmacy dashboard's order figures.
    { provide: PHARMACY_DASHBOARD_READ_PORT, useClass: PrismaPharmacyDashboardReadAdapter },
    // Module 08's `delivery.job.created` -> `fulfillments.deliveryJobId` (Work 42A). A guarded write
    // of the reference column only; failures are recovered by `npm run maintenance:backfill-delivery-job-refs`.
    { provide: FULFILLMENT_DELIVERY_JOB_LINK_REPOSITORY, useClass: PrismaFulfillmentDeliveryJobLinkRepository },
    DeliveryJobCreatedHandler,
    // Work 45 — periodic recovery of references the handler missed, through Module 08's read-only
    // `DELIVERY_JOB_REFERENCE_READ_PORT` and the same guarded link.
    { provide: DELIVERY_JOB_REFERENCE_CANDIDATE_REPOSITORY, useClass: PrismaDeliveryJobReferenceCandidateRepository },
    DeliveryJobReferenceReconciler,
    // Work 55 — durable customer cancellation: persisted intent, the saga, and its recovery worker.
    { provide: ORDER_CANCELLATION_REQUEST_REPOSITORY, useClass: PrismaOrderCancellationRequestRepository },
    OrderCancellationWorkflow,
    OrderCancellationReconciler,
    // Work 95: the prepaid checkout saga's payment steps (in-request and by event) and its timeout.
    PrepaidPaymentService,
    PaymentOutcomeHandler,
    UnpaidOrderReconciler,
    // Work 96: capture at fulfilment (order.ready) and its retry sweep.
    PrepaidCaptureService,
    OrderReadyCaptureHandler,
    PaymentCaptureReconciler,
    // Work 103 (G14): the order follows its delivery.
    OrderDeliveryProgressService,
    DeliveryProgressHandler,
    // Module 16 Work 55 — open cancellations (pending / needing attention), explicit columns only.
    { provide: ORDER_CANCELLATION_OPERATIONS_READ_PORT, useClass: PrismaOrderCancellationOperationsReadAdapter },
    // Work 55 — pharmacy-decline recovery: derived candidates, the confirmation reconciler, its view.
    { provide: DECLINE_RECOVERY_REPOSITORY, useClass: PrismaDeclineRecoveryRepository },
    DeclineConfirmationReconciler,
    { provide: DECLINE_RECOVERY_READ_PORT, useClass: DeclineRecoveryReadService },
    { provide: FULFILLMENT_REPOSITORY, useClass: PrismaFulfillmentRepository },
    { provide: UNIT_OF_WORK, useClass: PrismaUnitOfWork },

    // Cross-module outbound ports (own copies per ADR-002)
    { provide: CATALOG_PORT, useClass: CatalogPortAdapter },
    { provide: ADDRESS_PORT, useClass: AddressPortAdapter },
    { provide: IDENTITY_PORT, useClass: IdentityPortAdapter },
    { provide: PHARMACY_PORT, useClass: PharmacyPortAdapter },

    // Cart (§9.1)
    GetActiveCartQuery,
    AddCartItemCommand,
    UpdateCartItemQuantityCommand,
    RemoveCartItemCommand,
    ClearCartCommand,
    ValidateCartCommand,
    QuoteCheckoutCommand,

    // Checkout saga (§9.2)
    CheckoutCommand,

    // Orders (§9.3)
    ListOrdersQuery,
    GetOrderQuery,
    GetOrderInvoiceQuery,
    CancelOrderCommand,
    PayOrderCommand,
    ReviewOrderPrescriptionCommand,
    RxRequestCommands,
    // Work 136: the pharmacist's check of the original paper prescription.
    PaperPrescriptionCommand,
    { provide: ORDER_PAPER_REPOSITORY, useClass: PrismaOrderPaperRepository },
    RxRequestQuoteCommands,
    RxRequestQueries,
    RxRequestExpirySweeper,
    { provide: RX_REQUEST_REPOSITORY, useClass: PrismaRxRequestRepository },
    { provide: RX_REQUEST_PHARMACIES_PORT, useClass: PrismaRxRequestPharmaciesAdapter },

    // Pharmacy fulfillment (§9.4)
    ListPharmacyOrdersQuery,
    GetPharmacyOrderQuery,
    GetPharmacyDashboardQuery,
    AcceptFulfillmentCommand,
    DeclineFulfillmentCommand,
    PrepareFulfillmentCommand,
    MarkReadyCommand,
    NotifyDriversCommand,
  ],
  exports: [ORDER_ANALYTICS_READ_PORT, ORDER_RECIPIENT_READ_PORT, ORDER_OPERATIONS_READ_PORT, ORDER_BACKLOG_SUMMARY_READ_PORT, FULFILLMENT_OPERATIONS_READ_PORT, ORDER_CANCELLATION_OPERATIONS_READ_PORT, DECLINE_RECOVERY_READ_PORT, ORDER_OWNERSHIP_READ_PORT, ORDER_REVIEW_ELIGIBILITY_PORT],
})
export class OrdersModule {}
