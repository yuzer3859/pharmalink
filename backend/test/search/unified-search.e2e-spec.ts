import request from 'supertest';
import { auth, body } from '../support/fixtures';
import { closeTestApp, createTestApp, TestContext } from '../support/test-app';
import { registeredProvider } from '../provider-directory/support';

/**
 * Work 182: one search across everything (module-14 §3.2): `GET /search?q` returns the first few
 * medicines, pharmacies, doctors, providers and tests, each with its total, with the same typo
 * tolerance as the single searches, and is logged once.
 */
describe('Search — one search across everything (Work 182, e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await closeTestApp(ctx);
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const send = (token: string, path: string, payload: object) => request(ctx.server).post(path).set(...auth(token)).send(payload);

  /** A lab named Bethel with a blood test, and a hospital — both in the search projections. */
  async function healthcare() {
    const lab = await registeredProvider(ctx, { type: 'LAB', displayName: 'Bethel Medical Laboratory' });
    await send(lab.token, '/provider/locations', { name: 'Bole branch', city: 'Addis Ababa', lat: 9.0108, lng: 38.7613 }).expect(201);
    await send(lab.token, '/provider/services', { type: 'LAB_TEST', name: 'Complete blood count', code: 'CBC', price: 25000 }).expect(201);
    const hospital = await registeredProvider(ctx, { displayName: 'Tikur Anbessa Hospital', admin: lab.platformAdmin });
    await send(hospital.token, '/provider/locations', { name: 'Main campus', city: 'Addis Ababa', lat: 9.0206, lng: 38.7469 }).expect(201);
    await ctx.drainOutbox();
    return { lab, hospital };
  }

  it('groups results by kind, with totals, and logs the search once', async () => {
    const { lab } = await healthcare();
    const all = body(await request(ctx.server).get('/search?q=blood').expect(200));
    expect(all).toMatchObject({ q: 'blood', match: 'EXACT', didYouMean: null });
    const groups = all.groups as Record<string, { items: Array<Record<string, unknown>>; total: number }>;
    expect(Object.keys(groups).sort()).toEqual(['doctors', 'medicines', 'pharmacies', 'providers', 'services']);
    expect(groups.services.total).toBe(1);
    expect(groups.services.items[0]).toMatchObject({ name: 'Complete blood count', provider: expect.objectContaining({ providerId: lab.providerId }) });
    expect(groups.medicines.total).toBe(0);
    expect(all.total).toBe(Object.values(groups).reduce((sum, g) => sum + g.total, 0));
    expect(await ctx.prisma.searchQueryLog.count({ where: { normalized: 'blood' } })).toBe(1);
    expect(await ctx.prisma.searchQueryLog.count({ where: { normalized: 'blood', entityType: null } })).toBe(1);
  });

  it('finds providers by name across kinds, tolerates typos and says what it showed', async () => {
    const { lab, hospital } = await healthcare();
    const named = body(await request(ctx.server).get('/search?q=bethel').expect(200));
    expect((named.groups as Record<string, { items: Array<{ providerId?: string }> }>).providers.items.map((i) => i.providerId)).toEqual([lab.providerId]);

    const typo = body(await request(ctx.server).get('/search?q=anbesa%20hospitl').expect(200));
    expect(typo).toMatchObject({ match: 'SIMILAR', didYouMean: 'Tikur Anbessa Hospital' });
    expect((typo.groups as Record<string, { items: Array<{ providerId?: string }> }>).providers.items.map((i) => i.providerId)).toContain(hospital.providerId);

    const none = body(await request(ctx.server).get('/search?q=zzqxv').expect(200));
    expect(none).toMatchObject({ total: 0, match: null, didYouMean: null });
  });

  it('needs words, caps the group size, and takes a location only as a pair', async () => {
    await request(ctx.server).get('/search').expect(400);
    await request(ctx.server).get('/search?q=blood&size=11').expect(400);
    await request(ctx.server).get('/search?q=blood&lat=9.01').expect(400);
    await request(ctx.server).get('/search?q=blood&lat=9.01&lng=38.76&size=2').expect(200);
  });
});
