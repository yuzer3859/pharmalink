import { StagingSeeder } from '../../src/cli/staging-seed/staging-seeder';
import {
  FIXTURE_ACCOUNTS,
  FIXTURE_DISPUTE_REASON,
  FIXTURE_FEATURE_FLAG,
  FIXTURE_ORDERS,
  FIXTURE_ORGANIZATIONS,
  FIXTURE_PRODUCTS,
} from '../../src/cli/staging-seed/fixtures';
import { HEALTHCARE_ACCOUNTS, SEED_DOCTOR, SEED_HOSPITAL, SEED_LAB } from '../../src/cli/staging-seed/healthcare-fixtures';
import { SHELF_CATEGORIES, SHELF_INITIAL_QUANTITY, SHELF_PRODUCTS, WALK_PRODUCT_SHELF } from '../../src/cli/staging-seed/shelf-fixtures';
import { DOCUMENT_STORAGE_PORT, IDocumentStoragePort, parseDocumentRef } from '../../src/shared/storage/document-storage.port';
import { closeTestApp, createTestApp, TestContext } from '../support/test-app';

/**
 * Work 80: the staging verification baseline, built by the real application commands against real
 * PostgreSQL. The CLI's staging guard is covered by its unit spec; here the seeder runs directly
 * against the disposable test database.
 *
 * What only this can show: that every fixture state is reachable through the commands the seed
 * calls (in the order it calls them), and that a second run changes nothing.
 */
describe('Staging seed (e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.reset();
  });

  afterAll(async () => {
    await closeTestApp(ctx);
  });

  const lines: string[] = [];
  const seed = () => new StagingSeeder(ctx.app, (line) => lines.push(line)).run();

  /** Row counts of every table the seed writes, to prove the second run is a no-op. */
  async function counts() {
    const p = ctx.prisma;
    return {
      users: await p.user.count(),
      userRoles: await p.userRole.count(),
      organizations: await p.organization.count(),
      verifications: await p.verificationRequest.count(),
      pharmacies: await p.pharmacy.count(),
      branches: await p.branch.count(),
      products: await p.product.count(),
      orders: await p.order.count(),
      payments: await p.payment.count(),
      refunds: await p.refund.count(),
      settlements: await p.settlement.count(),
      jobs: await p.deliveryJob.count(),
      collections: await p.codCollection.count(),
      disputes: await p.codDispute.count(),
      flags: await p.featureFlag.count(),
      categories: await p.category.count(),
      images: await p.productImage.count(),
      listings: await p.inventoryListing.count(),
    };
  }

  it('creates every fixture state on the first run, and changes nothing on the second', async () => {
    const first = await seed();
    expect(first.created.length).toBeGreaterThan(0);
    const afterFirst = await counts();
    const auditAfterFirst = await ctx.prisma.auditLog.count();

    const second = await seed();
    expect(second.created).toEqual([]);
    expect(await counts()).toEqual(afterFirst);
    // Replays write no new audit entries either.
    expect(await ctx.prisma.auditLog.count()).toBe(auditAfterFirst);
  });

  it('leaves the accounts active, verified and without a password', async () => {
    for (const account of FIXTURE_ACCOUNTS) {
      const user = await ctx.prisma.user.findFirstOrThrow({
        where: account.email ? { email: account.email } : { phone: account.phone },
        include: { userRoles: { include: { role: true } } },
      });
      expect(user.status).toBe('ACTIVE');
      expect(user.passwordHash).toBeNull();
      expect(user.primaryRole).toBe(account.primaryRole);
      if (account.email) expect(user.emailVerifiedAt).not.toBeNull();
      if (account.roleKey) expect(user.userRoles.map((r) => r.role.key)).toContain(account.roleKey);
    }
  });

  it('leaves one organisation per lifecycle state, and a per-round copy of each one-shot fixture', async () => {
    const expected: Record<string, { org: string; pharmacy?: string }> = {
      ACTIVE_TRANSACTING: { org: 'ACTIVE', pharmacy: 'ACTIVE' },
      ACTIVE_NOT_ACTIVATED: { org: 'ACTIVE', pharmacy: 'PENDING' },
      PENDING_APPROVAL: { org: 'PENDING_APPROVAL' },
      REJECTED: { org: 'REJECTED' },
      SUSPENDED: { org: 'SUSPENDED' },
    };
    for (const fixture of FIXTURE_ORGANIZATIONS) {
      const org = await ctx.prisma.organization.findFirstOrThrow({ where: { name: fixture.legalName } });
      expect({ key: fixture.key, status: org.status }).toEqual({ key: fixture.key, status: expected[fixture.outcome].org });
      if (fixture.licenseNumber) {
        expect(org.licenseNumber).toBe(fixture.licenseNumber);
        expect(org.licenseExpiresAt!.getTime()).toBeGreaterThan(Date.now());
      }
      const pharmacy = await ctx.prisma.pharmacy.findUnique({ where: { organizationId: org.id } });
      if (expected[fixture.outcome].pharmacy) expect(pharmacy?.transactingStatus).toBe(expected[fixture.outcome].pharmacy);
    }
  });

  it('leaves a pending verification of every type', async () => {
    const pending = await ctx.prisma.verificationRequest.groupBy({ by: ['type'], where: { status: 'PENDING' }, _count: true });
    const byType = Object.fromEntries(pending.map((p) => [p.type, p._count]));
    // Two of each: one per walk round (Admin, Super Admin), plus the document-preview holder (Work 92).
    expect(byType).toEqual({ PHARMACY_LICENSE: 4, FAYDA: 2, DRIVER_DOCS: 3, DOCTOR_LICENSE: 2 });
  });

  it('leaves a pending request whose documents are stored, for the document preview (Work 92)', async () => {
    const holder = FIXTURE_ACCOUNTS.find((a) => a.key === 'driverPreview')!;
    const user = await ctx.prisma.user.findFirstOrThrow({ where: { phone: holder.phone! } });
    const request = await ctx.prisma.verificationRequest.findFirstOrThrow({ where: { userId: user.id, type: 'DRIVER_DOCS' } });
    expect(request.status).toBe('PENDING');
    const storage = ctx.app.get<IDocumentStoragePort>(DOCUMENT_STORAGE_PORT, { strict: false });
    const docs = request.documents as Array<{ kind: string; storageRef: string }>;
    expect(docs.map((d) => d.kind)).toEqual(['DRIVING_LICENSE', 'VEHICLE_REGISTRATION']);
    for (const doc of docs) {
      const ref = parseDocumentRef(doc.storageRef);
      expect(ref?.ownerId).toBe(user.id);
      expect(await storage.describe(ref!)).toEqual(expect.objectContaining({ contentType: 'application/pdf' }));
    }
  });

  it('leaves a product in every catalogue status', async () => {
    for (const fixture of FIXTURE_PRODUCTS) {
      const product = await ctx.prisma.product.findFirstOrThrow({ where: { nameEn: fixture.nameEn } });
      expect({ key: fixture.key, status: product.status }).toEqual({ key: fixture.key, status: fixture.outcome });
    }
    const statuses = new Set(FIXTURE_PRODUCTS.map((p) => p.outcome));
    expect(statuses).toEqual(new Set(['DRAFT', 'PENDING_REVIEW', 'ACTIVE', 'REJECTED', 'DEPRECATED', 'DELISTED']));
  });

  it('stocks the pharmacy shelf: every category, and every product active, pictured, priced and in stock at Bole Main (Work 146)', async () => {
    const categories = await ctx.prisma.category.findMany({ where: { slug: { in: SHELF_CATEGORIES.map((c) => c.slug) } } });
    expect(categories.map((c) => c.slug).sort()).toEqual(SHELF_CATEGORIES.map((c) => c.slug).sort());
    // Work 149: the names carry the owner's reviewed Amharic.
    for (const c of SHELF_CATEGORIES) expect(categories.find((row) => row.slug === c.slug)?.nameAm).toBe(c.nameAm);

    for (const fixture of SHELF_PRODUCTS) {
      const product = await ctx.prisma.product.findFirstOrThrow({
        where: { nameEn: fixture.nameEn },
        include: { images: true, categories: { include: { category: true } } },
      });
      expect({ key: fixture.key, status: product.status, type: product.type, price: product.price }).toEqual({
        key: fixture.key,
        status: 'ACTIVE',
        type: fixture.type,
        price: fixture.price,
      });
      expect(product.images.map((i) => ({ url: i.url, isPrimary: i.isPrimary }))).toEqual([{ url: `/products/${fixture.image}`, isPrimary: true }]);
      expect(product.categories.map((c) => c.category.slug)).toEqual([fixture.category]);
      const listing = await ctx.prisma.inventoryListing.findFirstOrThrow({ where: { catalogProductId: product.id }, include: { branch: true } });
      expect(listing.branch.name).toBe('Bole Main');
      expect(listing.price).toBe(fixture.price);
    }
    expect(SHELF_INITIAL_QUANTITY).toBeGreaterThan(0);

    for (const walk of WALK_PRODUCT_SHELF) {
      const fixture = FIXTURE_PRODUCTS.find((p) => p.key === walk.fixtureKey)!;
      const product = await ctx.prisma.product.findFirstOrThrow({ where: { nameEn: fixture.nameEn }, include: { images: true } });
      expect(product.images.map((i) => i.url)).toEqual([`/products/${walk.image}`]);
    }
  });

  it('leaves payments, refunds, a settlement and COD collections with one open dispute', async () => {
    const payments = new Map<string, string>();
    for (const fixture of FIXTURE_ORDERS.filter((o) => !o.isCod)) {
      const order = await ctx.prisma.order.findUniqueOrThrow({ where: { orderNumber: fixture.orderNumber } });
      const payment = await ctx.prisma.payment.findFirstOrThrow({ where: { orderId: order.id } });
      payments.set(fixture.key, payment.status);
    }
    expect(Object.fromEntries(payments)).toEqual({
      captured: 'CAPTURED',
      partialRefund: 'PARTIALLY_REFUNDED',
      fullRefund: 'REFUNDED',
      authorizedOnly: 'AUTHORIZED',
    });
    expect(await ctx.prisma.refund.count()).toBe(2);
    expect(await ctx.prisma.settlement.count()).toBe(1);

    const collections = await ctx.prisma.codCollection.findMany({ include: { disputes: true } });
    expect(collections).toHaveLength(3);
    const disputes = collections.flatMap((c) => c.disputes);
    // One open dispute per walk round.
    expect(disputes).toHaveLength(2);
    for (const dispute of disputes) expect(dispute).toMatchObject({ status: 'OPEN', reason: FIXTURE_DISPUTE_REASON });
  });

  it('creates the walk feature flag switched off', async () => {
    const flag = await ctx.prisma.featureFlag.findUniqueOrThrow({ where: { key: FIXTURE_FEATURE_FLAG } });
    expect(flag.status).not.toBe('ON');
  });

  it('leaves a hospital, a lab with times and a doctor with availability, all findable (Work 183)', async () => {
    const p = ctx.prisma;
    const hospital = await p.healthcareProvider.findFirstOrThrow({ where: { displayName: SEED_HOSPITAL.displayName } });
    const lab = await p.healthcareProvider.findFirstOrThrow({ where: { displayName: SEED_LAB.displayName } });
    expect([hospital.transactingStatus, lab.transactingStatus]).toEqual(['ACTIVE', 'ACTIVE']);
    expect(await p.department.count({ where: { providerId: hospital.id } })).toBe(SEED_HOSPITAL.departments.length);
    expect(await p.serviceOffering.count({ where: { providerId: lab.id } })).toBe(SEED_LAB.services.length);
    for (const mode of ['AT_CENTER', 'HOME_COLLECTION'] as const) {
      expect(await p.diagnosticSlot.count({ where: { providerId: lab.id, mode, startAt: { gt: new Date() } } })).toBeGreaterThan(0);
    }

    for (const account of HEALTHCARE_ACCOUNTS) {
      const user = await p.user.findFirstOrThrow({ where: { email: account.email } });
      expect({ key: account.key, status: user.status, password: user.passwordHash }).toEqual({ key: account.key, status: 'ACTIVE', password: null });
    }
    const doctorUser = await p.user.findFirstOrThrow({ where: { email: HEALTHCARE_ACCOUNTS.find((a) => a.key === 'doctor')!.email } });
    expect(doctorUser.primaryRole).toBe('DOCTOR');
    const doctor = await p.doctorProfile.findFirstOrThrow({ where: { userId: doctorUser.id } });
    expect(doctor).toMatchObject({ status: 'ACTIVE', acceptsTelemedicine: true, consultationFeeTele: SEED_DOCTOR.profile.consultationFeeTele });
    // Work 189: her photo is stored and served.
    expect(doctor.photoUrl).toMatch(/^doc:doctor-photo\//);
    expect(await p.doctorAffiliation.count({ where: { doctorId: doctor.id, providerId: hospital.id } })).toBe(1);
    for (const type of ['IN_PERSON', 'TELEMEDICINE'] as const) {
      expect(await p.appointmentSlot.count({ where: { doctorId: doctor.id, appointmentType: type, status: 'OPEN', startAt: { gt: new Date() } } })).toBeGreaterThan(0);
    }

    // In the search projections at once.
    expect(await p.searchDocument.count({ where: { entityType: 'PROVIDER', entityId: { in: [hospital.id, lab.id] } } })).toBeGreaterThanOrEqual(2);
    expect(await p.searchDocument.count({ where: { entityType: 'DOCTOR', entityId: doctor.id } })).toBeGreaterThanOrEqual(1);
    expect(await p.searchDocument.count({ where: { entityType: 'DIAGNOSTIC_SERVICE' } })).toBeGreaterThanOrEqual(SEED_LAB.services.length);
  });

  it('leaves the demo customer with a saved address on the map (Work 192)', async () => {
    const demo = FIXTURE_ACCOUNTS.find((a) => a.key === 'demoCustomer')!;
    const user = await ctx.prisma.user.findFirstOrThrow({ where: { email: demo.email! } });
    const addresses = await ctx.prisma.address.findMany({ where: { userId: user.id, deletedAt: null } });
    expect(addresses).toHaveLength(1);
    expect(addresses[0]).toMatchObject({ isDefault: true, lat: expect.any(Number), lng: expect.any(Number) });
  });
});
