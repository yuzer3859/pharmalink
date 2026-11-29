import { describe, expect, it, vi } from 'vitest';
import { ApiError } from './apiClient';
import type { SessionRequest } from './auth.service';
import { addressLabel, createFacilityLabService, labErrorMessage, nextSteps, resultProblem, slotProblem, windowLabel, type SlotForm } from './facilityLab.service';
import { PORTALS } from '@/config/navigation';
import { pageFor } from '@/routes/pageRegistry';
import { FacilityLabTimesPage } from '@/features/facility/FacilityLabTimesPage';
import { FacilityLabBookingsPage } from '@/features/facility/FacilityLabBookingsPage';
import { FacilityHomeVisitsPage } from '@/features/facility/FacilityHomeVisitsPage';

const BOOKING = '11111111-1111-4111-8111-111111111111';
const ITEM = '22222222-2222-4222-8222-222222222222';
const form: SlotForm = {
  locationId: '33333333-3333-4333-8333-333333333333',
  mode: 'HOME_COLLECTION',
  fromDate: '2026-12-01',
  toDate: '2026-12-07',
  weekdays: [5, 1, 3],
  startTime: '08:00',
  endTime: '12:00',
  intervalMinutes: '120',
  capacity: '4',
};
const file = (type: string, size = 100) => ({ name: 'result.pdf', type, size }) as unknown as File;

describe('lab pages in the facility portal (Work 175)', () => {
  it('says what is wrong with a batch of times', () => {
    expect(slotProblem(form)).toBeNull();
    expect(slotProblem({ ...form, locationId: '' })).toMatch(/location/);
    expect(slotProblem({ ...form, toDate: '2026-11-30' })).toMatch(/before the first day/);
    expect(slotProblem({ ...form, weekdays: [] })).toMatch(/weekday/);
    expect(slotProblem({ ...form, endTime: '08:00' })).toMatch(/after the start/);
    expect(slotProblem({ ...form, intervalMinutes: '300' })).toMatch(/5 to 240/);
    expect(slotProblem({ ...form, intervalMinutes: '240', endTime: '10:00' })).toMatch(/shorter than one time/);
    expect(slotProblem({ ...form, capacity: '0' })).toMatch(/1 to 50/);
  });

  it('says what is missing from a result', () => {
    expect(resultProblem({ file: null, analytes: [{ name: '', value: '' }] })).toMatch(/file or enter/);
    expect(resultProblem({ file: null, analytes: [{ name: '', value: '13' }] })).toMatch(/name/);
    expect(resultProblem({ file: null, analytes: [{ name: 'Haemoglobin', value: '13' }] })).toBeNull();
    expect(resultProblem({ file: file('text/html'), analytes: [] })).toMatch(/PDF, JPEG or PNG/);
    expect(resultProblem({ file: file('application/pdf', 11 * 1024 * 1024), analytes: [] })).toMatch(/10 MB/);
    expect(resultProblem({ file: file('application/pdf'), analytes: [] })).toBeNull();
  });

  it('offers the steps that fit the booking, at the centre and at home', () => {
    expect(nextSteps({ status: 'CONFIRMED', fulfillmentMode: 'AT_CENTER', homeCollection: null })).toEqual(['check-in', 'no-show', 'collect', 'cancel']);
    expect(nextSteps({ status: 'CHECKED_IN', fulfillmentMode: 'AT_CENTER', homeCollection: null })).toEqual(['collect']);
    expect(nextSteps({ status: 'SAMPLE_COLLECTED', fulfillmentMode: 'AT_CENTER', homeCollection: null })).toEqual(['processing', 'reject-sample']);
    expect(nextSteps({ status: 'RESULT_READY', fulfillmentMode: 'AT_CENTER', homeCollection: null })).toEqual([]);
    const home = (status: string, visit: string) => nextSteps({ status, fulfillmentMode: 'HOME_COLLECTION', homeCollection: { status: visit } });
    expect(home('CONFIRMED', 'SCHEDULED')).toEqual(['assign', 'cancel']);
    expect(home('CONFIRMED', 'COLLECTOR_ASSIGNED')).toEqual(['assign', 'en-route', 'failed', 'cancel']);
    expect(home('CONFIRMED', 'EN_ROUTE')).toEqual(['collected', 'failed', 'cancel']);
    expect(home('SAMPLE_COLLECTED', 'COLLECTED')).toEqual(['at-lab', 'reject-sample']);
    expect(home('PROCESSING', 'DROPPED_AT_LAB')).toEqual(['reject-sample']);
  });

  it('calls the lab API with the right paths and bodies', async () => {
    const request = vi.fn(async () => ({ items: [] })) as unknown as SessionRequest;
    const service = createFacilityLabService(request);
    await service.createSlots(form);
    expect(request).toHaveBeenLastCalledWith('/provider/diagnostics/slots', {
      method: 'POST',
      body: { locationId: form.locationId, mode: 'HOME_COLLECTION', fromDate: '2026-12-01', toDate: '2026-12-07', weekdays: [1, 3, 5], startTime: '08:00', endTime: '12:00', intervalMinutes: 120, capacity: 4 },
    });
    await service.slots({ from: '2026-12-01', mode: 'AT_CENTER' });
    expect(request).toHaveBeenLastCalledWith('/provider/diagnostics/slots?from=2026-12-01&mode=AT_CENTER', { method: 'GET' });
    await service.step(BOOKING, 'check-in');
    expect(request).toHaveBeenLastCalledWith(`/provider/diagnostics/bookings/${BOOKING}/check-in`, { method: 'POST', body: {} });
    await service.step(BOOKING, 'en-route');
    expect(request).toHaveBeenLastCalledWith(`/provider/diagnostics/bookings/${BOOKING}/home/en-route`, { method: 'POST', body: {} });
    await service.step(BOOKING, 'failed', ' Nobody home ');
    expect(request).toHaveBeenLastCalledWith(`/provider/diagnostics/bookings/${BOOKING}/home/failed`, { method: 'POST', body: { reason: 'Nobody home' } });
    await service.step(BOOKING, 'reject-sample', 'Haemolysed');
    expect(request).toHaveBeenLastCalledWith(`/provider/diagnostics/bookings/${BOOKING}/reject-sample`, { method: 'POST', body: { reason: 'Haemolysed' } });
    await service.issueResult(BOOKING, ITEM, { analytes: [{ name: ' LDL ', value: ' 160 ', unit: '', flag: 'HIGH' }, { name: ' ', value: '' }] });
    expect(request).toHaveBeenLastCalledWith(`/provider/diagnostics/bookings/${BOOKING}/items/${ITEM}/result`, { method: 'POST', body: { analytes: [{ name: 'LDL', value: '160', flag: 'HIGH' }] } });
    await service.homeVisits({ date: '2026-12-01', mine: true });
    expect(request).toHaveBeenLastCalledWith('/provider/diagnostics/home-visits?date=2026-12-01&mine=true', { method: 'GET' });
  });

  it('uploads a result file to the signed address and returns its reference', async () => {
    const request = vi.fn(async () => ({ storageRef: 'doc:lab-result/b/1', upload: { url: 'https://files.test/put', method: 'PUT', headers: {} } })) as unknown as SessionRequest;
    const put = vi.fn(async () => ({ ok: true }) as Response);
    const ref = await createFacilityLabService(request).uploadResultFile(BOOKING, ITEM, file('application/pdf', 1234), put as unknown as typeof fetch);
    expect(ref).toBe('doc:lab-result/b/1');
    expect(request).toHaveBeenCalledWith(`/provider/diagnostics/bookings/${BOOKING}/items/${ITEM}/result/uploads`, { method: 'POST', body: { contentType: 'application/pdf', bytes: 1234 } });
    expect(put).toHaveBeenCalledWith('https://files.test/put', expect.objectContaining({ method: 'PUT' }));
    const failing = vi.fn(async () => ({ ok: false, status: 500 }) as Response);
    await expect(createFacilityLabService(request).uploadResultFile(BOOKING, ITEM, file('application/pdf'), failing as unknown as typeof fetch)).rejects.toMatchObject({ code: 'UPLOAD_FAILED' });
  });

  it('explains refusals and shows addresses and windows the way people read them', () => {
    expect(labErrorMessage(new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'x', { code: 'LOCATION_NOT_ON_MAP' }), 'f')).toMatch(/on the map/);
    expect(labErrorMessage(new ApiError(409, 'INVALID_APPOINTMENT_STATE', 'x'), 'f')).toMatch(/moved on/);
    expect(labErrorMessage(new Error('boom'), 'fallback')).toBe('fallback');
    expect(addressLabel({ addressLine: 'Kazanchis, Bldg 4', woreda: '03', city: 'Addis Ababa', landmark: 'the post office' })).toBe('Kazanchis, Bldg 4, Woreda 03, Addis Ababa, near the post office');
    expect(addressLabel(null)).toBe('—');
    expect(windowLabel('2026-12-01T06:00:00.000Z', '2026-12-01T08:00:00.000Z')).toBe('09:00–11:00');
  });

  it('adds the three lab pages to the facility portal', () => {
    for (const path of ['lab-times', 'lab-bookings', 'home-visits']) expect(PORTALS.facility.nav.find((i) => i.path === path)?.permission).toBe('facility:view');
    expect(pageFor('facility', 'lab-times')).toBe(FacilityLabTimesPage);
    expect(pageFor('facility', 'lab-bookings')).toBe(FacilityLabBookingsPage);
    expect(pageFor('facility', 'home-visits')).toBe(FacilityHomeVisitsPage);
  });
});
