export const DRIVER_RENOTIFY_PORT = Symbol('DRIVER_RENOTIFY_PORT');

export interface DriverRenotifyResult {
  /** OFFERED: a driver has the offer now; ALREADY_OFFERED: one already had it; NO_DRIVER: nobody is online and eligible. */
  outcome: 'OFFERED' | 'ALREADY_OFFERED' | 'NO_DRIVER';
  /** When the pharmacy may ask again. */
  nextAllowedAt: Date;
}

/**
 * Work 187: Module 08's inbound port for a pharmacy's "Notify drivers" on an order that is ready
 * and still waiting for a driver. It starts a new round of offers (every eligible driver may be
 * offered the job up to three more times; a driver who declined in an earlier round may be asked
 * again) and dispatches at once. At most once a minute per order. Module 06 checks that the
 * caller works at the order's pharmacy before calling it.
 */
export interface IDriverRenotifyPort {
  notifyDrivers(input: { orderId: string; actorUserId: string }): Promise<DriverRenotifyResult>;
}
