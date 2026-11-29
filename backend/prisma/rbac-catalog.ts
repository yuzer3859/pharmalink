import { PrismaClient } from '@prisma/client';

/**
 * System roles (module-01 §5) and the representative permission catalog (§6.2). Extracted from
 * the seed script so integration tests can re-apply the exact same catalog they will run against
 * in development, instead of hand-rolling a divergent fixture.
 */
export const ROLES: Array<{ key: string; name: string; scope: 'PLATFORM' | 'ORG' | 'INDIVIDUAL' }> = [
  { key: 'CUSTOMER', name: 'Customer', scope: 'INDIVIDUAL' },
  { key: 'PHARMACY_OWNER', name: 'Pharmacy Owner', scope: 'ORG' },
  { key: 'PHARMACY_MANAGER', name: 'Pharmacy Manager', scope: 'ORG' },
  { key: 'PHARMACIST', name: 'Pharmacist', scope: 'ORG' },
  { key: 'CASHIER', name: 'Cashier', scope: 'ORG' },
  { key: 'INVENTORY_STAFF', name: 'Inventory Staff', scope: 'ORG' },
  { key: 'DRIVER', name: 'Driver', scope: 'INDIVIDUAL' },
  { key: 'DOCTOR', name: 'Doctor', scope: 'INDIVIDUAL' },
  { key: 'HOSPITAL_ADMIN', name: 'Hospital Administrator', scope: 'ORG' },
  { key: 'DIAGNOSTIC_CENTER_ADMIN', name: 'Diagnostic Center Administrator', scope: 'ORG' },
  { key: 'CUSTOMER_SUPPORT', name: 'Customer Support', scope: 'PLATFORM' },
  { key: 'FINANCE_OFFICER', name: 'Finance Officer', scope: 'PLATFORM' },
  { key: 'ADMIN', name: 'Admin', scope: 'PLATFORM' },
  { key: 'SUPER_ADMIN', name: 'Super Admin', scope: 'PLATFORM' },
];

export const PERMISSIONS: Array<{
  key: string;
  resource: string;
  action: string;
  scope?: 'own' | 'org' | 'any';
}> = [
  { key: 'auth:login', resource: 'auth', action: 'login' },
  { key: 'profile:read:own', resource: 'profile', action: 'read', scope: 'own' },
  { key: 'profile:update:own', resource: 'profile', action: 'update', scope: 'own' },
  { key: 'beneficiary:manage:own', resource: 'beneficiary', action: 'manage', scope: 'own' },
  // Module 02 — Profiles, Slice 1 (backend/docs/02-profiles-spec.md §7.2).
  { key: 'address:read:own', resource: 'address', action: 'read', scope: 'own' },
  { key: 'address:manage:own', resource: 'address', action: 'manage', scope: 'own' },
  { key: 'order:create:own', resource: 'order', action: 'create', scope: 'own' },
  { key: 'order:read:own', resource: 'order', action: 'read', scope: 'own' },
  { key: 'prescription:upload:own', resource: 'prescription', action: 'upload', scope: 'own' },
  { key: 'prescription:verify', resource: 'prescription', action: 'verify' },
  // Module 05 — Prescription & Matching, Slice 1 (backend/docs/05-prescription-matching-spec.md
  // §7.2).
  { key: 'prescription:read:own', resource: 'prescription', action: 'read', scope: 'own' },
  { key: 'matching:read:own', resource: 'matching', action: 'read', scope: 'own' },
  { key: 'matching:create:own', resource: 'matching', action: 'create', scope: 'own' },
  { key: 'catalog:manage:org', resource: 'catalog', action: 'manage', scope: 'org' },
  // Module 03 — Catalog, Slice 1 (backend/docs/03-catalog-spec.md §7.1). `catalog:read:any` is
  // reserved for a future authenticated-read variant only (§14.1) — it is seeded here but never
  // granted to a role and never attached to a route in this slice; public reads use a bare
  // `@Public()` and need no permission at all.
  { key: 'catalog:read:any', resource: 'catalog', action: 'read', scope: 'any' },
  { key: 'catalog:manage:any', resource: 'catalog', action: 'manage', scope: 'any' },
  { key: 'inventory:manage:org', resource: 'inventory', action: 'manage', scope: 'org' },
  // Module 04 — Pharmacy & Inventory, Slice 1 (backend/docs/04-pharmacy-inventory-spec.md §7.2).
  { key: 'pharmacy:manage:org', resource: 'pharmacy', action: 'manage', scope: 'org' },
  { key: 'pharmacy:register', resource: 'pharmacy', action: 'register' },
  // Work 65: a verified customer applies to own a pending pharmacy organisation
  // (`POST /organizations/pharmacy`). Applying only: approval and activation stay with admins.
  { key: 'pharmacy:apply:own', resource: 'pharmacy', action: 'apply', scope: 'own' },
  // Reserved for a future authenticated availability read (§7.2) — seeded but never granted to
  // a role and never attached to a route in this slice; the public route uses `@Public()`.
  { key: 'availability:read:any', resource: 'availability', action: 'read', scope: 'any' },
  { key: 'order:read:org', resource: 'order', action: 'read', scope: 'org' },
  { key: 'order:fulfill:org', resource: 'order', action: 'fulfill', scope: 'org' },
  { key: 'payment:collect:org', resource: 'payment', action: 'collect', scope: 'org' },
  // Module 07 — Payment, HTTP slice (architecture/module-07-payment-wallet.md §9.1). The catalog
  // had no customer-facing payment permission: `payment:collect:org` is the CASHIER's COD
  // collection capability, not a customer authorizing their own order's payment.
  //
  // Capture and void are `:any` and granted to finance/admin rather than to a customer or a
  // pharmacy, because §9.1 describes them as internal saga operations. Their normal path is
  // Module 06 calling the exported inbound port in-process; the HTTP routes exist for
  // operational intervention, which is a finance responsibility.
  { key: 'payment:create:own', resource: 'payment', action: 'create', scope: 'own' },
  { key: 'payment:read:own', resource: 'payment', action: 'read', scope: 'own' },
  { key: 'payment:capture:any', resource: 'payment', action: 'capture', scope: 'any' },
  { key: 'payment:void:any', resource: 'payment', action: 'void', scope: 'any' },
  // Module 07 — Wallet (§9.4). One permission, `own`-scoped, for the two read routes. There is
  // deliberately no `wallet:spend` permission: §9.4 makes wallet spend internal to the checkout
  // saga, reached through `IWalletPort` in-process, so no route needs one — and a customer holding
  // a spend permission could move their own money outside a checkout. Top-up has no permission
  // either while it has no route.
  { key: 'wallet:read:own', resource: 'wallet', action: 'read', scope: 'own' },
  // Module 07 — Coupons (§9.5 — "Admin CRUD /admin/finance/coupons — `coupon:manage` (Admin)").
  // Deliberately not folded into a broader `finance:*` permission: §9.5 names this exact key, and
  // the finance permissions are the Finance Officer's payout/refund authority, which is a
  // different job from curating promotions. Unscoped, like `prescription:verify` and
  // `pharmacy:register`, because a coupon belongs to the platform rather than to an owner.
  { key: 'coupon:manage', resource: 'coupon', action: 'manage' },
  { key: 'staff:manage:org', resource: 'staff', action: 'manage', scope: 'org' },
  { key: 'settlement:read:org', resource: 'settlement', action: 'read', scope: 'org' },
  { key: 'delivery:accept:own', resource: 'delivery', action: 'accept', scope: 'own' },
  { key: 'delivery:update:own', resource: 'delivery', action: 'update', scope: 'own' },
  // The read counterpart of the two above, added by the driver-earnings work (module-08 §3.5
  // F-ERN-02, `GET /driver/earnings`). `DRIVER` held only write verbs on `delivery`, and
  // guarding a read with `delivery:update:own` would make this catalogue misdescribe the route.
  // Narrow on purpose: `own` scope, granted only to `DRIVER`, and it authorizes nothing beyond
  // reading delivery records the caller already owns — not a finance permission, which the
  // Module 07 settlement work will define when it has a consumer for one.
  { key: 'delivery:read:own', resource: 'delivery', action: 'read', scope: 'own' },
  { key: 'appointment:manage:own', resource: 'appointment', action: 'manage', scope: 'own' },
  { key: 'hospital:manage:org', resource: 'hospital', action: 'manage', scope: 'org' },
  { key: 'lab:manage:org', resource: 'lab', action: 'manage', scope: 'org' },
  { key: 'labresult:release:org', resource: 'labresult', action: 'release', scope: 'org' },
  { key: 'support:account:read', resource: 'support', action: 'account_read' },
  { key: 'support:recovery:assist', resource: 'support', action: 'recovery_assist' },
  { key: 'finance:refund:any', resource: 'finance', action: 'refund', scope: 'any' },
  { key: 'finance:settlement:any', resource: 'finance', action: 'settlement', scope: 'any' },
  { key: 'finance:report:any', resource: 'finance', action: 'report', scope: 'any' },
  { key: 'user:suspend:any', resource: 'user', action: 'suspend', scope: 'any' },
  { key: 'user:reactivate:any', resource: 'user', action: 'reactivate', scope: 'any' },
  { key: 'provider:verify:any', resource: 'provider', action: 'verify', scope: 'any' },
  { key: 'verification:queue:read', resource: 'verification', action: 'queue_read' },
  { key: 'review:moderate:any', resource: 'review', action: 'moderate', scope: 'any' },
  // §6.2 lists rbac management as "Super Admin (Admin: read-only)". A single `rbac:manage` key
  // cannot express that split, so reads are carved out into their own permission.
  { key: 'rbac:read', resource: 'rbac', action: 'read' },
  { key: 'rbac:manage', resource: 'rbac', action: 'manage' },
  { key: 'config:manage:global', resource: 'config', action: 'manage_global' },
  { key: 'admin:manage', resource: 'admin', action: 'manage' },
  { key: 'audit:read:any', resource: 'audit', action: 'read', scope: 'any' },
  // Module 16 — operational analytics (architecture/module-16-admin-platform.md §9.7 names
  // `analytics:read` for `/admin/analytics/*`). Added by Work 08 because no existing read key
  // spans accounts, catalogue, providers, orders and delivery at once: every other read
  // permission is one resource's (`rbac:read`, `audit:read:any`, `verification:queue:read`), and
  // `finance:report:any` is the finance desk's, not an operations dashboard's.
  { key: 'analytics:read', resource: 'analytics', action: 'read' },
  // Module 13 — Notifications, Work 01: a user's own in-app notification center. Granted wherever
  // `profile:read:own` is — i.e. to every role, because every account holder can be the recipient
  // of an account notification (suspension, reactivation) — and to `SUPER_ADMIN` by wildcard.
  { key: 'notification:read:own', resource: 'notification', action: 'read', scope: 'own' },
  // Module 13 — Notifications, Work 11: changing one's own notification settings. No existing
  // key covers a notification write; this follows the `*:manage:own` convention
  // (`address:manage:own`) and is granted beside every `notification:read:own`. It guards
  // `PUT /notification-preferences/:category` and (Work 14) registering / revoking one's own push
  // devices, `POST` / `DELETE /notification-devices`.
  { key: 'notification:manage:own', resource: 'notification', action: 'manage', scope: 'own' },
  // Module 13 Work 19 — the notification suppression list (destinations Resend reported as hard
  // bounces or complaints). Administrative only: reading it and removing an entry are operations
  // over every user's delivery, so neither `notification:*:own` key (a user's own settings) nor a
  // broad `admin:*` grant fits. Granted to ADMIN alone; SUPER_ADMIN holds them by wildcard.
  { key: 'suppression:read:any', resource: 'suppression', action: 'read', scope: 'any' },
  { key: 'suppression:manage:any', resource: 'suppression', action: 'manage', scope: 'any' },
  // Module 16 Work 20 — read-only visibility into Module 13's notification delivery queue (jobs,
  // attempt history, counts). Named after `verification:queue:read`, the existing key for reading
  // an operational queue; distinct from `notification:read:own` (a user's own inbox) and from
  // Module 08's `delivery:*` (driver jobs). Read only — the one mutation is Work 21's key below. ADMIN only.
  { key: 'notification:queue:read', resource: 'notification', action: 'queue_read' },
  // Module 16 Work 21 — requeueing an EXHAUSTED delivery job, the queue's only mutation. A separate
  // key from `notification:queue:read`, so seeing the queue never implies changing it. ADMIN only.
  { key: 'notification:queue:manage', resource: 'notification', action: 'queue_manage' },
  // Module 16 Work 35 — reading any order's operational record (status, totals, fulfillments, payment
  // status) for investigation. The platform-wide counterpart of `order:read:own` (a customer's) and
  // `order:read:org` (a pharmacy's); not `analytics:read`, which is for aggregate counts. Read only —
  // it grants no order, payment or delivery action. ADMIN only.
  { key: 'order:read:any', resource: 'order', action: 'read', scope: 'any' },
  // Module 16 Work 36 — reading any delivery job's operational record (Module 08 status, timeline,
  // COD collection state) for investigation. The platform-wide counterpart of `delivery:read:own` (a
  // driver's); not `analytics:read`, which is for aggregate counts. Read only — it grants no
  // assignment, status, tracking, proof, COD or earnings action. ADMIN only.
  { key: 'delivery:read:any', resource: 'delivery', action: 'read', scope: 'any' },
  // Module 16 Work 37 — reading any driver profile's operational state (availability, shift, job
  // counts by status) for investigation. Separate from `delivery:read:any` because it describes
  // people's working state rather than individual deliveries; not `analytics:read`, which is for
  // aggregate counts. Read only — it grants no activation, suspension, availability or assignment
  // action. ADMIN only.
  { key: 'driver:read:any', resource: 'driver', action: 'read', scope: 'any' },
  // Module 16 Work 47 — reading any pharmacy's operational record (stored statuses, eligibility,
  // branch and listing counts) for investigation. The platform-wide counterpart of
  // `pharmacy:manage:org` (an owner's); not `analytics:read`, which is for aggregates, and not
  // `provider:verify:any`, which decides verification. Read only — it grants no pharmacy, licence,
  // branch, listing or stock action. ADMIN only.
  { key: 'pharmacy:read:any', resource: 'pharmacy', action: 'read', scope: 'any' },
  // Work 160 — reading any healthcare provider's record (Module 09). Read only. ADMIN only.
  { key: 'provider:read:any', resource: 'provider', action: 'read', scope: 'any' },
  // Work 161 — a facility administrator runs their own directory profile (Module 09).
  { key: 'provider:manage:org', resource: 'provider', action: 'manage', scope: 'org' },
  // Work 166 — a doctor runs their own professional profile; administrators read any doctor (Module 10).
  { key: 'doctor:manage:own', resource: 'doctor', action: 'manage', scope: 'own' },
  { key: 'doctor:read:any', resource: 'doctor', action: 'read', scope: 'any' },
  // Work 168 — a patient books, reads, reschedules and cancels their own appointments (Module 10).
  { key: 'appointment:book:own', resource: 'appointment', action: 'book', scope: 'own' },
  // Work 172 — a patient books, reads and cancels their own lab tests (Module 11).
  { key: 'diagnostics:book:own', resource: 'diagnostics', action: 'book', scope: 'own' },
  // Work 177 — a patient or a doctor takes part in their own consultations (Module 12).
  { key: 'consultation:join:own', resource: 'consultation', action: 'join', scope: 'own' },
  // Work 179 — a patient keeps their health records and decides who sees them; a doctor reads a
  // patient's records only while the patient shares them (Module 12, BRULE-39).
  { key: 'records:manage:own', resource: 'records', action: 'manage', scope: 'own' },
  { key: 'records:read:shared', resource: 'records', action: 'read' },
  // Module 16 Work 82 — seeing the maker-checker queue (`/admin/approvals`). Read and decide share
  // the route; *deciding* a request also needs that action's own permission (e.g.
  // `finance:refund:any`), checked in the command, and never one's own request. ADMIN and
  // FINANCE_OFFICER, the two roles whose actions go behind it.
  { key: 'approval:read:any', resource: 'approval', action: 'read', scope: 'any' },
  // Module 07 Work 83 — sending a settlement's payout and verifying where payouts go (module-07
  // §15.3: disbursement never shares a permission with generation). FINANCE_OFFICER only;
  // SUPER_ADMIN by wildcard, and even then a second officer decides through maker-checker.
  { key: 'finance:payout:any', resource: 'finance', action: 'payout', scope: 'any' },
  // Module 16 Work 85 — asking for, approving and using a read-only support "view as" session.
  // ADMIN only (SUPER_ADMIN by wildcard); a second administrator always approves.
  { key: 'support:impersonate:any', resource: 'support', action: 'impersonate', scope: 'any' },
  // Module 16 Work 86 — general disputes (§9.6's `dispute:manage`). Working cases: ADMIN and
  // FINANCE_OFFICER (a refund resolution also needs finance:refund:any). Opening and following one's
  // own: CUSTOMER.
  { key: 'dispute:manage:any', resource: 'dispute', action: 'manage', scope: 'any' },
  { key: 'dispute:create:own', resource: 'dispute', action: 'create', scope: 'own' },
  // Module 16 Work 88 — admin activity and anomaly monitoring. SUPER_ADMIN only (by wildcard): the
  // view watches administrators, so no administrator role is granted it.
  { key: 'staff:monitor:any', resource: 'staff', action: 'monitor', scope: 'any' },
  // Module 16 Work 90 — asynchronous CSV reports. ADMIN and FINANCE_OFFICER (SUPER_ADMIN by
  // wildcard); each report type also needs that data's own read permission.
  { key: 'report:generate:any', resource: 'report', action: 'generate', scope: 'any' },
  // Module 15 Work 91 — writing, editing and reporting reviews of one's own completed orders.
  { key: 'review:create:own', resource: 'review', action: 'create', scope: 'own' },
];

/** Role -> permission keys, mirroring the "Roles" column of module-01 §6.2. */
export const ROLE_PERMISSIONS: Record<string, string[]> = {
  CUSTOMER: [
    'auth:login',
    // Module 16 Work 86 — opening and following one's own disputes.
    'dispute:create:own',
    // Work 91: reviews of one's own completed orders.
    'review:create:own',
    'profile:read:own',
    'notification:read:own',
    'notification:manage:own',
    'profile:update:own',
    'beneficiary:manage:own',
    'order:create:own',
    'order:read:own',
    'prescription:upload:own',
    // Module 05 — Prescription & Matching, Slice 1 (§7.2).
    'prescription:read:own',
    'matching:read:own',
    'matching:create:own',
    'address:read:own',
    'address:manage:own',
    // Module 07 — Payment, HTTP slice (§9.1): a customer pays for, and reads, their own order's
    // payment. Capture and void are deliberately not granted here.
    'payment:create:own',
    'payment:read:own',
    // Module 07 — Wallet (§9.4): a customer reads their own wallet and its history. Spend stays
    // internal to the checkout saga and needs no grant.
    'wallet:read:own',
    // Work 65 — apply for a pending pharmacy organisation; the org-scoped PHARMACY_OWNER
    // membership it creates carries the owner's permissions, not this role.
    'pharmacy:apply:own',
    // Work 168 — book a doctor.
    'appointment:book:own',
    // Work 172 — book a lab test.
    'diagnostics:book:own',
    // Work 177 — take part in one's own consultations.
    'consultation:join:own',
    // Work 179 — one's own health records and who may see them.
    'records:manage:own',
  ],
  PHARMACY_OWNER: [
    'auth:login',
    'profile:read:own',
    'notification:read:own',
    'notification:manage:own',
    'profile:update:own',
    'catalog:manage:org',
    'inventory:manage:org',
    'order:read:org',
    'order:fulfill:org',
    'staff:manage:org',
    'settlement:read:org',
    // Module 04 — Pharmacy & Inventory, Slice 1 (§7.2): owner-level only, not shared with
    // managers/inventory staff.
    'pharmacy:manage:org',
    'pharmacy:register',
  ],
  PHARMACY_MANAGER: [
    'auth:login',
    'profile:read:own',
    'notification:read:own',
    'notification:manage:own',
    'profile:update:own',
    'catalog:manage:org',
    'inventory:manage:org',
    'order:read:org',
    'order:fulfill:org',
    'staff:manage:org',
  ],
  PHARMACIST: [
    'auth:login',
    'profile:read:own',
    'notification:read:own',
    'notification:manage:own',
    'profile:update:own',
    'prescription:verify',
    'order:read:org',
    'order:fulfill:org',
  ],
  CASHIER: [
    'auth:login',
    'profile:read:own',
    'notification:read:own',
    'notification:manage:own',
    'profile:update:own',
    'order:read:org',
    'payment:collect:org',
  ],
  INVENTORY_STAFF: [
    'auth:login',
    'profile:read:own',
    'notification:read:own',
    'notification:manage:own',
    'profile:update:own',
    'inventory:manage:org',
  ],
  DRIVER: [
    'auth:login',
    'profile:read:own',
    'notification:read:own',
    'notification:manage:own',
    'profile:update:own',
    'delivery:accept:own',
    'delivery:update:own',
    'delivery:read:own',
  ],
  DOCTOR: [
    'auth:login',
    'profile:read:own',
    'notification:read:own',
    'notification:manage:own',
    'profile:update:own',
    'appointment:manage:own',
    'doctor:manage:own',
    // Work 177 — run one's own consultations.
    'consultation:join:own',
    // Work 179 — read the records patients share with this doctor.
    'records:read:shared',
  ],
  HOSPITAL_ADMIN: [
    'auth:login',
    'profile:read:own',
    'notification:read:own',
    'notification:manage:own',
    'profile:update:own',
    'hospital:manage:org',
    'staff:manage:org',
    'provider:manage:org',
  ],
  DIAGNOSTIC_CENTER_ADMIN: [
    'auth:login',
    'profile:read:own',
    'notification:read:own',
    'notification:manage:own',
    'profile:update:own',
    'lab:manage:org',
    'labresult:release:org',
    'provider:manage:org',
  ],
  CUSTOMER_SUPPORT: [
    'auth:login',
    'profile:read:own',
    'notification:read:own',
    'notification:manage:own',
    'support:account:read',
    'support:recovery:assist',
  ],
  FINANCE_OFFICER: [
    'auth:login',
    'profile:read:own',
    'notification:read:own',
    'notification:manage:own',
    // Module 07 — Payment, HTTP slice (§9.1).
    'payment:capture:any',
    'payment:void:any',
    'finance:refund:any',
    'finance:settlement:any',
    'finance:report:any',
    // Module 16 Work 82 — the maker-checker queue.
    'approval:read:any',
    // Module 07 Work 83 — payouts and payout destinations.
    'finance:payout:any',
    // Module 16 Work 86 — disputes.
    'dispute:manage:any',
    // Work 90: reports (each type also needs its own read permission).
    'report:generate:any',
  ],
  ADMIN: [
    'auth:login',
    'profile:read:own',
    'notification:read:own',
    'notification:manage:own',
    'user:suspend:any',
    'user:reactivate:any',
    'provider:verify:any',
    'verification:queue:read',
    'review:moderate:any',
    'finance:report:any',
    'rbac:read',
    'audit:read:any',
    // Module 16 — operational analytics (Work 08). The dashboard is the administrator's; the
    // finance officer keeps `finance:report:any` and its own overview.
    'analytics:read',
    // Module 03 — Catalog, Slice 1 (backend/docs/03-catalog-spec.md §7.1).
    'catalog:manage:any',
    // Module 07 — Payment, HTTP slice (§9.1).
    'payment:capture:any',
    'payment:void:any',
    // Module 07 — Coupons (§9.5): the design assigns coupon curation to Admin, not to the
    // Finance Officer.
    'coupon:manage',
    // Module 13 Work 19 — notification suppression management.
    'suppression:read:any',
    'suppression:manage:any',
    // Module 16 Work 20 — notification delivery queue visibility.
    'notification:queue:read',
    // Module 16 Work 21 — manual retry of an exhausted delivery job.
    'notification:queue:manage',
    // Module 16 Work 35 — order operations visibility.
    'order:read:any',
    // Module 16 Work 36 — delivery operations visibility.
    'delivery:read:any',
    // Module 16 Work 37 — driver operations visibility.
    'driver:read:any',
    // Module 16 Work 47 — pharmacy operations visibility.
    'pharmacy:read:any',
    // Work 160 — healthcare provider records.
    'provider:read:any',
    // Work 166 — doctor records.
    'doctor:read:any',
    // Module 16 Work 82 — the maker-checker queue.
    'approval:read:any',
    // Module 16 Work 85 — support "view as".
    'support:impersonate:any',
    // Module 16 Work 86 — disputes.
    'dispute:manage:any',
    // Work 90: reports (each type also needs its own read permission).
    'report:generate:any',
  ],
  SUPER_ADMIN: ['*'],
};

/** Super-admin wildcard, matched by the PermissionsGuard's segment matcher. */
export const WILDCARD_PERMISSION = {
  key: '*',
  resource: '*',
  action: '*',
  description: 'Super-admin wildcard',
};

/**
 * Applies the role/permission catalog. Idempotent — safe to re-run against an existing database
 * and safe to call repeatedly between integration tests.
 */
export async function seedRbacCatalog(prisma: PrismaClient): Promise<void> {
  for (const role of ROLES) {
    await prisma.role.upsert({
      where: { key: role.key },
      create: { key: role.key, name: role.name, scope: role.scope, isSystem: true },
      update: { name: role.name, scope: role.scope },
    });
  }

  for (const permission of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { key: permission.key },
      create: permission,
      update: permission,
    });
  }

  await prisma.permission.upsert({
    where: { key: WILDCARD_PERMISSION.key },
    create: WILDCARD_PERMISSION,
    update: {},
  });

  const roles = await prisma.role.findMany();
  const permissions = await prisma.permission.findMany();
  const roleByKey = new Map(roles.map((r) => [r.key, r.id]));
  const permissionByKey = new Map(permissions.map((p) => [p.key, p.id]));

  for (const [roleKey, permissionKeys] of Object.entries(ROLE_PERMISSIONS)) {
    const roleId = roleByKey.get(roleKey);
    if (!roleId) continue;

    const permissionIds = permissionKeys
      .map((key) => permissionByKey.get(key))
      .filter((id): id is string => Boolean(id));

    await prisma.rolePermission.createMany({
      data: permissionIds.map((permissionId) => ({ roleId, permissionId })),
      skipDuplicates: true,
    });
  }
}
