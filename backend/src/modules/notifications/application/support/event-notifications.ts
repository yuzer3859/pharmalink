import type {
  AccountStatusChangedPayload,
  ImpersonationStartedPayload,
  LicenseExpiredPayload,
  ProviderDecisionPayload,
} from '../../../identity/domain/events';
import type { DisputeUpdatedPayload } from '../../../admin/domain/events';
import type { ReviewModeratedPayload } from '../../../reviews/domain/events';
import type {
  OrderAcceptedPayload,
  OrderCancelledPayload,
  OrderPlacedPayload,
  OrderReadyPayload,
} from '../../../orders/domain/events';
import type {
  PaymentCapturedPayload,
  PaymentFailedPayload,
  PaymentRefundedPayload,
  WalletMovementPayload,
} from '../../../payment/domain/events';
import type { PaymentRecipientView } from '../../../payment/application/ports/inbound/payment-recipient-read.port';
import type {
  CodCorrectionRecordedPayload,
  CodReconciledPayload,
  CodRemittedPayload,
  DeliveryFailedPayload,
  DeliveryStatusPayload,
  EarningAccruedPayload,
  JobAssignedPayload,
  JobOfferedPayload,
} from '../../../delivery/domain/events';
import type {
  MatchFailedPayload,
  OrderMatchedPayload,
  PrescriptionApprovedPayload,
  PrescriptionRejectedPayload,
  RematchTriggeredPayload,
} from '../../../prescription-matching/domain/events';
import type { PharmacyActivatedPayload, PharmacySuspendedPayload } from '../../../pharmacy-inventory/domain/events';
import type { RxRequestCustomerPayload, RxRequestPharmaciesPayload } from '../../../orders/domain/rx-request-events';
import type { AppointmentEventPayload } from '../../../doctors/domain/appointment-rules';
import type { LabEventPayload } from '../../../diagnostics/domain/diagnostics-rules';
import type { ConsultationEventPayload } from '../../../consultations/domain/consultation-rules';
import { NotificationData, NotificationTemplateCode } from '../../domain/templates';

/** The currency `WalletMovementPayload.amount` is defined in by Module 07's event contract. */
export const WALLET_EVENT_CURRENCY = 'ETB';

/** What one event asks Module 13 to tell one recipient. */
export interface NotificationIntent {
  recipientUserId: string;
  templateCode: NotificationTemplateCode;
  data: NotificationData;
}

/**
 * Event → notification, for the six events whose payload already names the recipient
 * (module-13 Work 01). Each mapping copies an explicit allow-list of fields into `data`; nothing
 * else from the event is kept. Not kept, on purpose:
 *
 * - `reviewerId` / `actorUserId` — who acted is the platform's business, not the recipient's.
 * - A suspension's `reason` — written by an administrator (or a sweep, as `LICENSE_EXPIRED:<type>`)
 *   for the audit trail, not addressed to the user. A verification rejection's `reason` *is*
 *   addressed to the applicant — Module 01 already reports it back on `/verification/status` —
 *   so that one is kept.
 * - `organizationId` and `customerUserId` — the recipient is the notification's owner already.
 */
export const EventNotifications = {
  providerApproved: (p: ProviderDecisionPayload): NotificationIntent => ({
    recipientUserId: p.userId,
    templateCode: NotificationTemplateCode.PROVIDER_VERIFICATION_APPROVED,
    data: { verificationRequestId: p.verificationRequestId, verificationType: p.verificationType },
  }),

  providerRejected: (p: ProviderDecisionPayload): NotificationIntent => ({
    recipientUserId: p.userId,
    templateCode: NotificationTemplateCode.PROVIDER_VERIFICATION_REJECTED,
    data: {
      verificationRequestId: p.verificationRequestId,
      verificationType: p.verificationType,
      reason: p.reason ?? null,
    },
  }),

  licenseExpired: (p: LicenseExpiredPayload): NotificationIntent => ({
    recipientUserId: p.userId,
    templateCode: NotificationTemplateCode.PROVIDER_LICENSE_EXPIRED,
    data: {
      verificationRequestId: p.verificationRequestId,
      verificationType: p.verificationType,
      expiredAt: p.expiredAt,
    },
  }),

  accountSuspended: (p: AccountStatusChangedPayload): NotificationIntent => ({
    recipientUserId: p.userId,
    templateCode: NotificationTemplateCode.ACCOUNT_SUSPENDED,
    data: {},
  }),

  /** Work 86: the complainant hears about every change they can see. */
  disputeUpdated: (p: DisputeUpdatedPayload): NotificationIntent => ({
    recipientUserId: p.userId,
    templateCode: NotificationTemplateCode.DISPUTE_UPDATED,
    data: { caseNumber: p.caseNumber, status: p.status, change: p.change },
  }),

  /** Work 91: the review's author hears that a moderator acted on it; never who, never the reason. */
  reviewModerated: (p: ReviewModeratedPayload): NotificationIntent => ({
    recipientUserId: p.userId,
    templateCode: NotificationTemplateCode.REVIEW_MODERATED,
    data: { move: p.move },
  }),

  /** Work 85: the account holder is told; who it was stays in the audit log. */
  accountImpersonated: (p: ImpersonationStartedPayload): NotificationIntent => ({
    recipientUserId: p.userId,
    templateCode: NotificationTemplateCode.ACCOUNT_IMPERSONATED,
    data: {},
  }),

  accountReactivated: (p: AccountStatusChangedPayload): NotificationIntent => ({
    recipientUserId: p.userId,
    templateCode: NotificationTemplateCode.ACCOUNT_REACTIVATED,
    data: {},
  }),

  orderPlaced: (p: OrderPlacedPayload): NotificationIntent => ({
    recipientUserId: p.customerUserId,
    templateCode: NotificationTemplateCode.ORDER_PLACED,
    data: { orderId: p.orderId, grandTotal: p.totals.grandTotal, currency: p.totals.currency },
  }),

  /**
   * Work 08 — the wallet's owner is the event's `userId`. `data` is the amount and its currency:
   * the payload carries `amount` only, and its contract defines it as "always positive ETB minor
   * units" (`WalletMovementPayload`), so the currency is that contract's, stated rather than
   * guessed. No balance (the event has none by design), no ledger reference, no payment or order.
   */
  walletCredited: (p: WalletMovementPayload): NotificationIntent => ({
    recipientUserId: p.userId,
    templateCode: NotificationTemplateCode.WALLET_CREDITED,
    data: { amount: p.amount, currency: WALLET_EVENT_CURRENCY },
  }),

  walletDebited: (p: WalletMovementPayload): NotificationIntent => ({
    recipientUserId: p.userId,
    templateCode: NotificationTemplateCode.WALLET_DEBITED,
    data: { amount: p.amount, currency: WALLET_EVENT_CURRENCY },
  }),
};

/**
 * Event → notification for the order lifecycle events that carry the `orderId` but not the
 * customer (module-13 Work 02). The recipient is supplied by the caller, resolved through Module
 * 06's `ORDER_RECIPIENT_READ_PORT` — never taken from anywhere else. `fulfillmentId` and
 * `pharmacyId` are not kept: the customer's notification is about their order.
 */
export const OrderLifecycleNotifications = {
  orderAccepted: (p: OrderAcceptedPayload, customerUserId: string): NotificationIntent => ({
    recipientUserId: customerUserId,
    templateCode: NotificationTemplateCode.ORDER_ACCEPTED,
    data: { orderId: p.orderId },
  }),

  orderReady: (p: OrderReadyPayload, customerUserId: string): NotificationIntent => ({
    recipientUserId: customerUserId,
    templateCode: NotificationTemplateCode.ORDER_READY,
    data: { orderId: p.orderId },
  }),

  /** `reason` is kept because the event carries it; the template words only `NO_PHARMACY_MATCH`. */
  orderCancelled: (p: OrderCancelledPayload, customerUserId: string): NotificationIntent => ({
    recipientUserId: customerUserId,
    templateCode: NotificationTemplateCode.ORDER_CANCELLED,
    data: { orderId: p.orderId, reason: p.reason ?? null },
  }),
};

/**
 * Event → notification for the payment events (module-13 Work 03). `payment.captured` and
 * `payment.failed` carry the `orderId`, so their recipient is the order's customer from Module 06's
 * `ORDER_RECIPIENT_READ_PORT`; `payment.refunded` carries only the `paymentId`, so its recipient,
 * order and currency come from Module 07's `PAYMENT_RECIPIENT_READ_PORT`.
 *
 * Not kept: `fee` (the platform's commission on the capture — the platform's accounting, not the
 * customer's), and anything a payment row holds beyond the view above. `reason` on a failure is
 * kept: Module 07 defines it as a sanitized, customer-safe sentence and already returns it to the
 * customer on `GET /payments/:id`.
 */
export const PaymentNotifications = {
  paymentCaptured: (p: PaymentCapturedPayload, customerUserId: string): NotificationIntent => ({
    recipientUserId: customerUserId,
    templateCode: NotificationTemplateCode.PAYMENT_CAPTURED,
    data: { paymentId: p.paymentId, orderId: p.orderId },
  }),

  paymentFailed: (p: PaymentFailedPayload, customerUserId: string): NotificationIntent => ({
    recipientUserId: customerUserId,
    templateCode: NotificationTemplateCode.PAYMENT_FAILED,
    data: { paymentId: p.paymentId, orderId: p.orderId, reason: p.reason ?? null },
  }),

  paymentRefunded: (p: PaymentRefundedPayload, payment: PaymentRecipientView): NotificationIntent => ({
    recipientUserId: payment.customerUserId,
    templateCode: NotificationTemplateCode.PAYMENT_REFUNDED,
    data: { paymentId: p.paymentId, orderId: payment.orderId, amount: p.amount, currency: payment.currency },
  }),
};

/**
 * Event → notification for the customer side of Module 08's status workflow (module-13 Work 04).
 * Every event names the order, so the recipient is the order's customer from Module 06's
 * `ORDER_RECIPIENT_READ_PORT` — the Work 02 path, unchanged. Module 08 is never asked.
 *
 * `data` is `{ orderId }` and nothing else. Not kept: `driverId` (a `driver_profiles.id` — the
 * customer is not addressed by, and does not need, the courier's identifier), `jobId` and
 * `fulfillmentId` (internal delivery and fulfillment handles), `status` (the template already is
 * the status), and on a failure the `reason` — free text the driver types, which no contract
 * defines as customer-safe.
 */
const deliveryIntent =
  (templateCode: NotificationTemplateCode) =>
  (p: DeliveryStatusPayload, customerUserId: string): NotificationIntent => ({
    recipientUserId: customerUserId,
    templateCode,
    data: { orderId: p.orderId },
  });

export const DeliveryNotifications = {
  orderPickedUp: deliveryIntent(NotificationTemplateCode.DELIVERY_PICKED_UP),
  orderEnRoute: deliveryIntent(NotificationTemplateCode.DELIVERY_EN_ROUTE),
  orderDelivered: deliveryIntent(NotificationTemplateCode.DELIVERY_DELIVERED),
  deliveryFailed: deliveryIntent(NotificationTemplateCode.DELIVERY_FAILED) as (
    p: DeliveryFailedPayload,
    customerUserId: string,
  ) => NotificationIntent,
};

/**
 * Event → notification for the driver side of Module 08 (module-13 Work 05). Every event names
 * its driver by `driver_profiles.id`; the recipient is that profile's Module 01 user, resolved by
 * Module 08's `DRIVER_RECIPIENT_READ_PORT` and supplied by the caller.
 *
 * `jobId` is kept on every one: it is the handle the driver's own surface is keyed by
 * (`/delivery/jobs/:id/...`, `/driver/jobs`), so it is what the notification links to. Never kept,
 * on any of them: `driverId` (the recipient already is the driver), `orderId`/`fulfillmentId`
 * (the customer's and pharmacy's handles), operator ids (`confirmedByUserId`, `reconciledByUserId`,
 * `createdByUserId`), `providerReference`, `collectionId`/`remittanceId`/`reconciliationId`/
 * `correctionId`/`earningId`, and `calculationVersion`. Per event:
 *
 * - offer — `expiresAt`, the deadline the offer is answered against. Not `offerId` or `round`.
 * - earning — `amount`, `currency`: what is owed and recorded, not what was paid.
 * - remitted — `remittedAmount`, `currency`, `reference` (the PharmaLink handover handle, the
 *   driver's receipt). Not the expected/collected figures or the method.
 * - reconciled — `outcome` only. No amounts.
 * - correction — `correctionType` only. Not the operator's `reason`, the original/corrected
 *   amounts or references: the correction's detail is the finance record's, not a notification's.
 */
export const DriverNotifications = {
  jobOffered: (p: JobOfferedPayload, driverUserId: string): NotificationIntent => ({
    recipientUserId: driverUserId,
    templateCode: NotificationTemplateCode.DRIVER_JOB_OFFERED,
    data: { jobId: p.jobId, expiresAt: p.expiresAt },
  }),

  /**
   * Work 09 — `delivery.job.assigned` (raised by `AcceptJobOfferCommand`, on first assignment and
   * on reassignment alike). `{ jobId }` only: not `offerId` (the offer is spent), `orderId` (the
   * customer's handle) or `driverId` (the recipient already is the driver).
   */
  jobAssigned: (p: JobAssignedPayload, driverUserId: string): NotificationIntent => ({
    recipientUserId: driverUserId,
    templateCode: NotificationTemplateCode.DRIVER_JOB_ASSIGNED,
    data: { jobId: p.jobId },
  }),

  earningAccrued: (p: EarningAccruedPayload, driverUserId: string): NotificationIntent => ({
    recipientUserId: driverUserId,
    templateCode: NotificationTemplateCode.DRIVER_EARNING_ACCRUED,
    data: { jobId: p.jobId, amount: p.amount, currency: p.currency },
  }),

  codRemitted: (p: CodRemittedPayload, driverUserId: string): NotificationIntent => ({
    recipientUserId: driverUserId,
    templateCode: NotificationTemplateCode.DRIVER_COD_REMITTED,
    data: { jobId: p.jobId, remittedAmount: p.remittedAmount, currency: p.currency, reference: p.reference },
  }),

  codReconciled: (p: CodReconciledPayload, driverUserId: string): NotificationIntent => ({
    recipientUserId: driverUserId,
    templateCode: NotificationTemplateCode.DRIVER_COD_RECONCILED,
    data: { jobId: p.jobId, outcome: p.outcome },
  }),

  codCorrectionRecorded: (p: CodCorrectionRecordedPayload, driverUserId: string): NotificationIntent => ({
    recipientUserId: driverUserId,
    templateCode: NotificationTemplateCode.DRIVER_COD_CORRECTION_RECORDED,
    data: { jobId: p.jobId, correctionType: p.type },
  }),
};

/**
 * Event → notification for Module 05 (module-13 Work 06). The prescription events name only the
 * prescription and the matching event only the match request; the customer is resolved by Module
 * 05's `PRESCRIPTION_RECIPIENT_READ_PORT` and supplied by the caller.
 *
 * Kept: the handle the customer's own surface is keyed by (`prescriptionId` →
 * `GET /prescriptions/:id`, `matchRequestId` → `GET /matching/:id`), and on a rejection the
 * pharmacist's `reason` — Module 05 records it for the customer (BRULE-14, BR-RX-05) and already
 * returns it to them as `rejectionReason`. Never kept: the approved `lines` (catalogue products and
 * quantities are medical detail), and nothing else of either record — no file reference, reviewer,
 * pharmacy or matching diagnostic is even on these events.
 */
export const PrescriptionNotifications = {
  prescriptionApproved: (p: PrescriptionApprovedPayload, customerUserId: string): NotificationIntent => ({
    recipientUserId: customerUserId,
    templateCode: NotificationTemplateCode.PRESCRIPTION_APPROVED,
    data: { prescriptionId: p.prescriptionId },
  }),

  prescriptionRejected: (p: PrescriptionRejectedPayload, customerUserId: string): NotificationIntent => ({
    recipientUserId: customerUserId,
    templateCode: NotificationTemplateCode.PRESCRIPTION_REJECTED,
    data: { prescriptionId: p.prescriptionId, reason: p.reason ?? null },
  }),

  matchFailed: (p: MatchFailedPayload, customerUserId: string): NotificationIntent => ({
    recipientUserId: customerUserId,
    templateCode: NotificationTemplateCode.MATCHING_FAILED,
    data: { matchRequestId: p.matchRequestId },
  }),

  /**
   * Work 10 — `{ matchRequestId }` only, the handle `GET /matching/:id` and `MATCHING_FAILED` use.
   * Not kept: `result` (the chosen pharmacy, branch, listings, reservations and quantities) and
   * `orderId` (the match request's own, null whenever the select precedes the order — as it does
   * inside checkout — so not a stable reference).
   */
  orderMatched: (p: OrderMatchedPayload, customerUserId: string): NotificationIntent => ({
    recipientUserId: customerUserId,
    templateCode: NotificationTemplateCode.MATCHING_ORDER_MATCHED,
    data: { matchRequestId: p.matchRequestId },
  }),

  /** Work 10 — `{ matchRequestId }` only; `excludedPharmacyId` is internal and never kept. */
  rematchTriggered: (p: RematchTriggeredPayload, customerUserId: string): NotificationIntent => ({
    recipientUserId: customerUserId,
    templateCode: NotificationTemplateCode.MATCHING_REMATCH_TRIGGERED,
    data: { matchRequestId: p.matchRequestId },
  }),
};

/**
 * Event → notification for Module 04's pharmacy state changes (module-13 Work 07). The recipient
 * is the pharmacy's organization owner, resolved by Module 04's `PHARMACY_RECIPIENT_READ_PORT` and
 * supplied by the caller.
 *
 * Kept: `pharmacyId` (the owner's handle on their pharmacy), and on a suspension its `reason` — a
 * platform code (`LICENSE_EXPIRED` | `MANUAL`), not free text. Not kept: `organizationId` (the
 * recipient's own organization adds nothing for them).
 */
/**
 * Work 134: prescription requests. Each event names its recipients; only the request's id (and, for
 * the customer, the accepting pharmacy's display name) is kept — no prescription content.
 */
export const RxRequestNotifications = {
  offered: (p: RxRequestPharmaciesPayload, recipientUserId: string): NotificationIntent => ({
    recipientUserId,
    templateCode: NotificationTemplateCode.RX_REQUEST_NEW,
    data: { requestId: p.requestId },
  }),
  withdrawn: (p: RxRequestPharmaciesPayload, recipientUserId: string): NotificationIntent => ({
    recipientUserId,
    templateCode: NotificationTemplateCode.RX_REQUEST_NO_LONGER_AVAILABLE,
    data: { requestId: p.requestId, reason: p.reason ?? null },
  }),
  reoffered: (p: RxRequestPharmaciesPayload, recipientUserId: string): NotificationIntent => ({
    recipientUserId,
    templateCode: NotificationTemplateCode.RX_REQUEST_AVAILABLE_AGAIN,
    data: { requestId: p.requestId },
  }),
  accepted: (p: RxRequestCustomerPayload): NotificationIntent => ({
    recipientUserId: p.customerUserId,
    templateCode: NotificationTemplateCode.RX_REQUEST_ACCEPTED,
    data: { requestId: p.requestId, pharmacyName: p.pharmacyName ?? null },
  }),
  reopened: (p: RxRequestCustomerPayload): NotificationIntent => ({
    recipientUserId: p.customerUserId,
    templateCode: NotificationTemplateCode.RX_REQUEST_REOPENED,
    data: { requestId: p.requestId },
  }),
  quoted: (p: RxRequestCustomerPayload): NotificationIntent => ({
    recipientUserId: p.customerUserId,
    templateCode: NotificationTemplateCode.RX_REQUEST_QUOTED,
    data: { requestId: p.requestId, grandTotal: p.grandTotal ?? null, currency: p.currency ?? null },
  }),
  ended: (p: RxRequestCustomerPayload): NotificationIntent => ({
    recipientUserId: p.customerUserId,
    templateCode: NotificationTemplateCode.RX_REQUEST_ENDED,
    data: { requestId: p.requestId, status: p.status ?? null },
  }),
};

export const PharmacyNotifications = {
  pharmacyActivated: (p: PharmacyActivatedPayload, ownerUserId: string): NotificationIntent => ({
    recipientUserId: ownerUserId,
    templateCode: NotificationTemplateCode.PHARMACY_ACTIVATED,
    data: { pharmacyId: p.pharmacyId },
  }),

  pharmacySuspended: (p: PharmacySuspendedPayload, ownerUserId: string): NotificationIntent => ({
    recipientUserId: ownerUserId,
    templateCode: NotificationTemplateCode.PHARMACY_SUSPENDED,
    data: { pharmacyId: p.pharmacyId, reason: p.reason },
  }),
};

/** One event delivered to one recipient is one notification, however often it is delivered. */
export function dedupeKeyFor(eventId: string, recipientUserId: string): string {
  return `${eventId}:${recipientUserId}`;
}

/** Work 168: doctor appointments, to the patient and to the doctor, each in their own words. */
const appointmentIntent =
  (templateCode: NotificationTemplateCode) =>
  (p: AppointmentEventPayload, recipientUserId: string): NotificationIntent => ({
    recipientUserId,
    templateCode,
    data: {
      role: recipientUserId === p.doctorUserId ? 'DOCTOR' : 'PATIENT',
      doctorName: p.doctorName,
      startsAtLabel: p.startsAtLabel,
      previousLabel: p.previousLabel ?? null,
      appointmentType: p.appointmentType,
      by: p.by ?? null,
      appointmentId: p.appointmentId,
    },
  });

export const AppointmentNotifications = {
  booked: appointmentIntent(NotificationTemplateCode.APPOINTMENT_BOOKED),
  cancelled: appointmentIntent(NotificationTemplateCode.APPOINTMENT_CANCELLED),
  rescheduled: appointmentIntent(NotificationTemplateCode.APPOINTMENT_RESCHEDULED),
};

/** Work 172: lab test bookings, to the patient. */
const labIntent =
  (templateCode: NotificationTemplateCode) =>
  (p: LabEventPayload, recipientUserId: string): NotificationIntent => ({
    recipientUserId,
    templateCode,
    data: { bookingId: p.bookingId, bookingNumber: p.bookingNumber, providerName: p.providerName, scheduledLabel: p.scheduledLabel, testCount: p.testCount, by: p.by ?? null, detail: p.detail ?? null },
  });

export const LabNotifications = {
  booked: labIntent(NotificationTemplateCode.LAB_BOOKED),
  cancelled: labIntent(NotificationTemplateCode.LAB_CANCELLED),
  // Work 173.
  resultReady: labIntent(NotificationTemplateCode.LAB_RESULT_READY),
  resultAmended: labIntent(NotificationTemplateCode.LAB_RESULT_AMENDED),
  sampleRejected: labIntent(NotificationTemplateCode.LAB_SAMPLE_REJECTED),
  // Work 174.
  collectorEnRoute: labIntent(NotificationTemplateCode.LAB_COLLECTOR_EN_ROUTE),
  homeCollectionFailed: labIntent(NotificationTemplateCode.LAB_HOME_COLLECTION_FAILED),
};

/** Work 177: consultations, to the patient. */
const consultationIntent =
  (templateCode: NotificationTemplateCode) =>
  (p: ConsultationEventPayload, recipientUserId: string): NotificationIntent => ({
    recipientUserId,
    templateCode,
    data: { sessionId: p.sessionId, appointmentId: p.appointmentId, doctorName: p.doctorName },
  });

export const ConsultationNotifications = {
  started: consultationIntent(NotificationTemplateCode.CONSULT_STARTED),
  ended: consultationIntent(NotificationTemplateCode.CONSULT_ENDED),
  prescriptionIssued: consultationIntent(NotificationTemplateCode.E_PRESCRIPTION_ISSUED),
};
