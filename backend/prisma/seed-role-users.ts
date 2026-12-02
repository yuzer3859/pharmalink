import { OrganizationType, PrimaryRole, PrismaClient, ProviderType } from '@prisma/client';
import { PasswordPolicy } from '../src/modules/identity/domain/value-objects/password-policy';
import { ScryptHasher } from '../src/modules/identity/infrastructure/security/scrypt-hasher';

/**
 * One sign-in account per role, for demos and testing on a hosted non-production stack.
 * Runs on every Coolify deploy, right after the role/permission seed (see compose.coolify.yml).
 *
 *   SEED_ROLE_USERS_PASSWORD      the password every seeded account signs in with. Unset: the
 *                                 script does nothing and exits 0, so the deploy is not blocked.
 *   SEED_ROLE_USERS_EMAIL_DOMAIN  optional; default `seed.pharmalink.test`. Accounts are
 *                                 `<local>@<domain>`, e.g. `pharmacist@seed.pharmalink.test`.
 *
 * Skips (with a warning, exit 0, so the deploy goes on) under NODE_ENV=production, where a shared,
 * known password on every role must never reach real data, and when the password fails the policy.
 *
 * Idempotent. A rerun creates only what is missing; for existing accounts it adds a missing role
 * grant and, when SEED_ROLE_USERS_PASSWORD changed, sets the new password and signs the account
 * out everywhere. It never changes an account's status, so an account an admin suspended stays
 * suspended.
 *
 * Organisation-scoped roles are granted in three seeded organisations, all ACTIVE with a licence
 * valid for a year: a pharmacy (owner, manager, pharmacist, cashier, inventory staff), a hospital
 * (hospital administrator) and a lab (diagnostic centre administrator, lab staff). The doctor
 * gets a licensed profile; the driver a vehicle, a service area and approved driver documents, so
 * the driver app can go online; the customer a profile and a default address, so checkout works. ADMIN and SUPER_ADMIN must enrol an
 * authenticator app at their first sign-in, as every administrator does.
 *
 * Plain Prisma, not the Nest application: it runs in the one-shot `migrate` container, which has
 * only DATABASE_URL. It therefore writes no audit entries (the audit log is hash-chained by
 * AuditService) and relays no events.
 */

const SEED_KEY = 'seed-role-users';
const LICENCE_VALIDITY_MS = 365 * 24 * 60 * 60 * 1000;

type OrgKey = 'pharmacy' | 'hospital' | 'lab';

interface RoleAccount {
  local: string;
  primaryRole: PrimaryRole;
  /** Catalog role granted (rbac-catalog.ts); null when the catalog has none (LAB_STAFF). */
  roleKey: string | null;
  org: OrgKey | null;
  fullName: string;
}

export const ROLE_ACCOUNTS: readonly RoleAccount[] = [
  { local: 'customer', primaryRole: 'CUSTOMER', roleKey: 'CUSTOMER', org: null, fullName: 'Seed Customer' },
  { local: 'pharmacy.owner', primaryRole: 'PHARMACY_OWNER', roleKey: 'PHARMACY_OWNER', org: 'pharmacy', fullName: 'Seed Pharmacy Owner' },
  { local: 'pharmacy.manager', primaryRole: 'PHARMACY_MANAGER', roleKey: 'PHARMACY_MANAGER', org: 'pharmacy', fullName: 'Seed Pharmacy Manager' },
  { local: 'pharmacist', primaryRole: 'PHARMACIST', roleKey: 'PHARMACIST', org: 'pharmacy', fullName: 'Seed Pharmacist' },
  { local: 'cashier', primaryRole: 'CASHIER', roleKey: 'CASHIER', org: 'pharmacy', fullName: 'Seed Cashier' },
  { local: 'inventory', primaryRole: 'INVENTORY_STAFF', roleKey: 'INVENTORY_STAFF', org: 'pharmacy', fullName: 'Seed Inventory Staff' },
  { local: 'doctor', primaryRole: 'DOCTOR', roleKey: 'DOCTOR', org: null, fullName: 'Dr. Seed Doctor' },
  { local: 'driver', primaryRole: 'DRIVER', roleKey: 'DRIVER', org: null, fullName: 'Seed Driver' },
  { local: 'hospital.admin', primaryRole: 'HOSPITAL_ADMIN', roleKey: 'HOSPITAL_ADMIN', org: 'hospital', fullName: 'Seed Hospital Admin' },
  { local: 'diagnostic.admin', primaryRole: 'DIAGNOSTIC_CENTER_ADMIN', roleKey: 'DIAGNOSTIC_CENTER_ADMIN', org: 'lab', fullName: 'Seed Diagnostic Admin' },
  { local: 'lab.staff', primaryRole: 'LAB_STAFF', roleKey: null, org: 'lab', fullName: 'Seed Lab Staff' },
  { local: 'support', primaryRole: 'CUSTOMER_SUPPORT', roleKey: 'CUSTOMER_SUPPORT', org: null, fullName: 'Seed Customer Support' },
  { local: 'finance', primaryRole: 'FINANCE_OFFICER', roleKey: 'FINANCE_OFFICER', org: null, fullName: 'Seed Finance Officer' },
  { local: 'admin', primaryRole: 'ADMIN', roleKey: 'ADMIN', org: null, fullName: 'Seed Admin' },
  { local: 'superadmin', primaryRole: 'SUPER_ADMIN', roleKey: 'SUPER_ADMIN', org: null, fullName: 'Seed Super Admin' },
];

interface SeedOrg {
  key: OrgKey;
  /** The account that owns the organisation. */
  ownerLocal: string;
  type: OrganizationType;
  providerType: ProviderType | null;
  name: string;
  licenseNumber: string;
}

const SEED_ORGS: readonly SeedOrg[] = [
  { key: 'pharmacy', ownerLocal: 'pharmacy.owner', type: 'PHARMACY', providerType: null, name: 'Seed Demo Pharmacy', licenseNumber: 'SEED-PH-0001' },
  { key: 'hospital', ownerLocal: 'hospital.admin', type: 'HOSPITAL', providerType: 'HOSPITAL', name: 'Seed Demo Hospital', licenseNumber: 'SEED-HO-0001' },
  { key: 'lab', ownerLocal: 'diagnostic.admin', type: 'LAB', providerType: 'LAB', name: 'Seed Demo Diagnostic Lab', licenseNumber: 'SEED-LB-0001' },
];

const prisma = new PrismaClient();
const hasher = new ScryptHasher();

async function main(): Promise<void> {
  const password = process.env.SEED_ROLE_USERS_PASSWORD ?? '';
  if (!password) {
    console.log('Role users: SEED_ROLE_USERS_PASSWORD is not set, skipped.');
    return;
  }
  if ((process.env.NODE_ENV ?? '').trim().toLowerCase() === 'production') {
    // Skip, never fail: a refusal here must not stop the deploy (the backend waits on `migrate`).
    console.error('Role users: SKIPPED, NODE_ENV is production. No accounts were seeded. Unset SEED_ROLE_USERS_PASSWORD there.');
    return;
  }
  const failures = new PasswordPolicy().check(password);
  if (failures.length > 0) {
    console.error(
      `Role users: SKIPPED, SEED_ROLE_USERS_PASSWORD (${password.length} characters) does not meet the password policy: ${failures.join(' ')} ` +
        'No accounts were seeded or changed. If the password contains "$", Docker Compose may have cut it short: avoid "$" or write it as "$$".',
    );
    return;
  }
  const domain = (process.env.SEED_ROLE_USERS_EMAIL_DOMAIN || 'seed.pharmalink.test').trim().toLowerCase();

  const userIds = new Map<string, string>();
  for (const account of ROLE_ACCOUNTS) {
    userIds.set(account.local, await ensureUser(`${account.local}@${domain}`, account, password));
  }

  const orgIds = new Map<OrgKey, string>();
  for (const org of SEED_ORGS) orgIds.set(org.key, await ensureOrganization(org, userIds.get(org.ownerLocal)!));

  for (const account of ROLE_ACCOUNTS) {
    const userId = userIds.get(account.local)!;
    if (account.roleKey) await ensureRole(userId, account.roleKey, account.org ? orgIds.get(account.org)! : null);
    await ensureProfile(userId, account);
  }

  console.log(`Role users: ${ROLE_ACCOUNTS.length} accounts ready, each signs in with SEED_ROLE_USERS_PASSWORD:`);
  for (const account of ROLE_ACCOUNTS) console.log(`  ${account.local}@${domain}  (${account.primaryRole})`);
}

async function ensureUser(email: string, account: RoleAccount, password: string): Promise<string> {
  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true, passwordHash: true, status: true } });
  if (!existing) {
    const now = new Date();
    const created = await prisma.user.create({
      data: {
        email,
        passwordHash: await hasher.hash(password),
        primaryRole: account.primaryRole,
        status: 'ACTIVE',
        emailVerifiedAt: now,
        preferredLanguage: 'en',
      },
      select: { id: true },
    });
    console.log(`  created ${email}`);
    return created.id;
  }

  if (!existing.passwordHash || !(await hasher.verify(password, existing.passwordHash))) {
    const now = new Date();
    await prisma.$transaction([
      prisma.user.update({ where: { id: existing.id }, data: { passwordHash: await hasher.hash(password) } }),
      prisma.session.updateMany({ where: { userId: existing.id, revokedAt: null }, data: { revokedAt: now } }),
      prisma.refreshToken.updateMany({ where: { userId: existing.id, revokedAt: null }, data: { revokedAt: now } }),
    ]);
    console.log(`  ${email}: password updated, signed out everywhere`);
  }
  if (existing.status !== 'ACTIVE') console.log(`  ${email}: left ${existing.status} (not changed by the seed)`);
  return existing.id;
}

async function ensureOrganization(org: SeedOrg, ownerUserId: string): Promise<string> {
  const licenseExpiresAt = new Date(Date.now() + LICENCE_VALIDITY_MS);
  let organization = await prisma.organization.findUnique({
    where: { ownerUserId_applicationKey: { ownerUserId, applicationKey: SEED_KEY } },
    select: { id: true },
  });
  if (!organization) {
    organization = await prisma.organization.create({
      data: {
        type: org.type,
        name: org.name,
        status: 'ACTIVE',
        ownerUserId,
        licenseNumber: org.licenseNumber,
        licenseExpiresAt,
        applicationKey: SEED_KEY,
      },
      select: { id: true },
    });
    console.log(`  created organisation ${org.name}`);
  }

  if (org.type === 'PHARMACY') {
    const pharmacy = await prisma.pharmacy.findUnique({ where: { organizationId: organization.id }, select: { id: true } });
    if (!pharmacy) {
      await prisma.pharmacy.create({
        data: { organizationId: organization.id, displayName: org.name, transactingStatus: 'ACTIVE', licenseStatus: 'VALID', licenseExpiresAt },
      });
      console.log(`  created pharmacy ${org.name}`);
    }
  } else if (org.providerType) {
    const provider = await prisma.healthcareProvider.findUnique({ where: { organizationId: organization.id }, select: { id: true } });
    if (!provider) {
      await prisma.healthcareProvider.create({
        data: {
          organizationId: organization.id,
          type: org.providerType,
          displayName: org.name,
          nameEn: org.name,
          transactingStatus: 'ACTIVE',
          licenseStatus: 'VALID',
          licenseExpiresAt,
        },
      });
      console.log(`  created provider ${org.name}`);
    }
  }
  return organization.id;
}

async function ensureRole(userId: string, roleKey: string, organizationId: string | null): Promise<void> {
  const role = await prisma.role.findUnique({ where: { key: roleKey }, select: { id: true } });
  if (!role) throw new Error(`Role ${roleKey} is missing: run the role/permission seed (npm run prisma:seed) first.`);
  // findFirst, not upsert: the unique index treats a NULL organizationId as distinct.
  const existing = await prisma.userRole.findFirst({ where: { userId, roleId: role.id, organizationId }, select: { id: true } });
  if (existing) return;
  await prisma.$transaction([
    prisma.userRole.create({ data: { userId, roleId: role.id, organizationId } }),
    // Cached permissions are keyed by this version; bump it so the new grant takes effect.
    prisma.user.update({ where: { id: userId }, data: { permVersion: { increment: 1 } } }),
  ]);
}

async function ensureProfile(userId: string, account: RoleAccount): Promise<void> {
  if (account.primaryRole === 'CUSTOMER') {
    await prisma.customerProfile.upsert({ where: { userId }, update: {}, create: { userId, fullName: account.fullName } });
    await ensureCustomerAddress(userId, account);
  } else if (account.primaryRole === 'DRIVER') {
    await ensureDriverReady(userId);
  } else if (account.primaryRole === 'DOCTOR') {
    await prisma.doctorProfile.upsert({
      where: { userId },
      update: {},
      create: {
        userId,
        fullName: account.fullName,
        specialty: 'General Practice',
        licenseNumber: 'SEED-MD-0001',
        licenseExpiresAt: new Date(Date.now() + LICENCE_VALIDITY_MS),
        isVerified: true,
        languages: ['Amharic', 'English'],
      },
    });
  }
}

/** Center of the seeded driver's service area: central Addis Ababa (Bole / Africa Avenue). */
const ADDIS_CENTER = { lat: 9.0108, lng: 38.7613 };

/**
 * A driver the driver app can put online: a vehicle and service area on the profile, and an
 * APPROVED `DRIVER_DOCS` verification (the delivery module's eligibility rule; without it going
 * online fails with DRIVER_NOT_VERIFIED). The approval carries no stored documents: this stack has
 * no document storage, so there is nothing to preview in the admin verification queue.
 */
async function ensureDriverReady(userId: string): Promise<void> {
  const ready = {
    vehicleType: 'MOTORCYCLE',
    plateNumber: 'AA-3-SEED01',
    serviceArea: { ...ADDIS_CENTER, radiusMeters: 20_000 },
    maxConcurrent: 3,
  };
  const profile = await prisma.driverProfile.findUnique({ where: { userId }, select: { vehicleType: true, serviceArea: true } });
  if (!profile) {
    await prisma.driverProfile.create({ data: { userId, ...ready } });
  } else if (!profile.vehicleType || profile.serviceArea === null) {
    // Fill a profile an earlier version of this seed left bare; never overwrite one that was edited.
    await prisma.driverProfile.update({ where: { userId }, data: ready });
  }

  const approved = await prisma.verificationRequest.findFirst({
    where: { userId, type: 'DRIVER_DOCS', status: 'APPROVED', OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
    select: { id: true },
  });
  if (!approved) {
    const now = new Date();
    await prisma.verificationRequest.create({
      data: { userId, type: 'DRIVER_DOCS', status: 'APPROVED', documents: [], submittedAt: now, reviewedAt: now, expiresAt: new Date(now.getTime() + LICENCE_VALIDITY_MS) },
    });
    console.log('  driver documents approved');
  }
}

/** A default delivery address in Kazanchis, so checkout in the customer app works straight away. */
async function ensureCustomerAddress(userId: string, account: RoleAccount): Promise<void> {
  if (await prisma.address.count({ where: { userId, deletedAt: null } })) return;
  await prisma.address.create({
    data: {
      userId,
      label: 'HOME',
      recipientName: account.fullName,
      recipientPhone: '+251910000901',
      region: 'Addis Ababa',
      city: 'Addis Ababa',
      subcity: 'Kirkos',
      landmark: 'Kazanchis, near the UNECA gate',
      addressLine: 'Kazanchis (seed)',
      lat: 9.0175,
      lng: 38.7690,
      isDefault: true,
    },
  });
  console.log('  customer address added');
}


main()
  .catch((err: unknown) => {
    console.error(`Role users seed failed: ${err instanceof Error ? err.message : 'unknown error'}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
