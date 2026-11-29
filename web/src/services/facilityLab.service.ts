import { ApiError } from './apiClient';
import { authService, type SessionRequest } from './auth.service';

/** Work 175: a lab's times, bookings, results and home visits (Works 172–174), for the facility portal. */

export type SlotMode = 'AT_CENTER' | 'HOME_COLLECTION';
export const MODE_LABELS: Record<SlotMode, string> = { AT_CENTER: 'At the centre', HOME_COLLECTION: 'Home collection' };

export interface LabSlot {
  slotId: string;
  locationId: string;
  mode: SlotMode;
  startAt: string;
  endAt: string;
  capacity: number;
  bookedCount: number;
  status: 'OPEN' | 'FULL' | 'BLOCKED';
}

export interface SlotForm {
  locationId: string;
  mode: SlotMode;
  fromDate: string;
  toDate: string;
  /** 0 = Sunday … 6 = Saturday. */
  weekdays: number[];
  startTime: string;
  endTime: string;
  intervalMinutes: string;
  capacity: string;
}

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export interface HomeVisitSummary {
  status: 'SCHEDULED' | 'COLLECTOR_ASSIGNED' | 'EN_ROUTE' | 'COLLECTED' | 'DROPPED_AT_LAB' | 'FAILED';
  windowStart: string;
  windowEnd: string;
  collectorUserId: string | null;
  collectedAt: string | null;
  droppedAt: string | null;
  failReason: string | null;
}

export interface HomeAddress {
  recipientName?: string;
  recipientPhone?: string;
  city?: string | null;
  subcity?: string | null;
  woreda?: string | null;
  landmark?: string | null;
  addressLine?: string | null;
  lat?: number | null;
  lng?: number | null;
}

export interface LabBookingRow {
  bookingId: string;
  bookingNumber: string;
  status: string;
  fulfillmentMode: SlotMode;
  scheduledAt: string | null;
  totalPrice: number;
  currency: string;
  cancelReason: string | null;
  items: Array<{ itemId: string; name: string; status: string; preparationInstructions: string | null }>;
  patient: { userId: string; email: string | null; phone: string | null };
  notes: string | null;
  homeCollection: HomeVisitSummary | null;
  homeAddress: HomeAddress | null;
}

export interface Analyte {
  name: string;
  value?: string | null;
  unit?: string | null;
  referenceRange?: string | null;
  flag?: 'NORMAL' | 'HIGH' | 'LOW' | 'CRITICAL' | null;
}

export interface LabResultVersion {
  resultId: string;
  version: number;
  status: 'READY' | 'AMENDED' | 'PENDING';
  issuedAt: string | null;
  hasFile: boolean;
  analytes: Analyte[];
}

export interface LabBookingDetail {
  bookingId: string;
  bookingNumber: string;
  status: string;
  scheduledAt: string | null;
  cancelReason: string | null;
  fulfillmentMode: SlotMode;
  homeCollection: (HomeVisitSummary & { address: HomeAddress | null }) | null;
  items: Array<{ itemId: string; name: string; status: string; results: LabResultVersion[] }>;
}

export interface HomeVisit {
  bookingId: string;
  bookingNumber: string;
  bookingStatus: string;
  status: HomeVisitSummary['status'];
  windowStart: string;
  windowEnd: string;
  address: HomeAddress | null;
  tests: string[];
  notes: string | null;
  patient: { userId: string; phone: string | null };
  collector: { userId: string; email: string | null; phone: string | null } | null;
  failReason: string | null;
}

export type CentreStep = 'check-in' | 'collect' | 'processing' | 'no-show';
export type HomeStep = 'assign' | 'en-route' | 'collected' | 'at-lab';

export const RESULT_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export const MAX_RESULT_FILE_BYTES = 10 * 1024 * 1024;

const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** What is wrong with a batch of times, or null. */
export function slotProblem(form: SlotForm): string | null {
  if (!form.locationId) return 'Choose the location.';
  if (!DATE.test(form.fromDate) || !DATE.test(form.toDate)) return 'Choose the first and last day.';
  if (form.toDate < form.fromDate) return 'The last day is before the first day.';
  if (form.weekdays.length === 0) return 'Choose at least one weekday.';
  if (!TIME.test(form.startTime) || !TIME.test(form.endTime)) return 'Enter the hours as HH:MM.';
  if (minutes(form.endTime) <= minutes(form.startTime)) return 'The end time must be after the start time.';
  const interval = Number(form.intervalMinutes);
  if (!Number.isInteger(interval) || interval < 5 || interval > 240) return 'Each time is 5 to 240 minutes long.';
  if (minutes(form.startTime) + interval > minutes(form.endTime)) return 'The hours are shorter than one time.';
  const capacity = Number(form.capacity);
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 50) return 'Each time takes 1 to 50 patients.';
  return null;
}

/** What is wrong with a result before it is issued, or null. */
export function resultProblem(input: { file: File | null; analytes: Analyte[] }): string | null {
  const values = input.analytes.filter((a) => a.name.trim() || a.value?.trim());
  if (!input.file && values.length === 0) return 'Attach the result file or enter at least one value.';
  if (values.some((a) => !a.name.trim())) return 'Give every value a name.';
  if (input.file) {
    if (!(RESULT_FILE_TYPES as readonly string[]).includes(input.file.type)) return 'A result file must be a PDF, JPEG or PNG.';
    if (input.file.size > MAX_RESULT_FILE_BYTES) return 'A result file must be up to 10 MB.';
  }
  return null;
}

/** Which steps a lab can take now on a booking (the server checks again). */
export function nextSteps(b: { status: string; fulfillmentMode: SlotMode; homeCollection: { status: string } | null }): Array<CentreStep | HomeStep | 'cancel' | 'reject-sample' | 'failed'> {
  const steps: Array<CentreStep | HomeStep | 'cancel' | 'reject-sample' | 'failed'> = [];
  if (b.fulfillmentMode === 'HOME_COLLECTION' && b.homeCollection) {
    const h = b.homeCollection.status;
    if (b.status === 'CONFIRMED' && (h === 'SCHEDULED' || h === 'COLLECTOR_ASSIGNED')) steps.push('assign');
    if (b.status === 'CONFIRMED' && h === 'COLLECTOR_ASSIGNED') steps.push('en-route');
    if (b.status === 'CONFIRMED' && h === 'EN_ROUTE') steps.push('collected');
    if (b.status === 'SAMPLE_COLLECTED' && h === 'COLLECTED') steps.push('at-lab');
    if (b.status === 'CONFIRMED' && (h === 'COLLECTOR_ASSIGNED' || h === 'EN_ROUTE')) steps.push('failed');
  } else {
    if (b.status === 'CONFIRMED') steps.push('check-in', 'no-show');
    if (b.status === 'CONFIRMED' || b.status === 'CHECKED_IN') steps.push('collect');
    if (b.status === 'SAMPLE_COLLECTED') steps.push('processing');
  }
  if (b.status === 'CONFIRMED') steps.push('cancel');
  if (b.status === 'SAMPLE_COLLECTED' || b.status === 'PROCESSING') steps.push('reject-sample');
  return steps;
}

export const STEP_LABELS: Record<string, string> = {
  'check-in': 'Check in',
  collect: 'Sample collected',
  processing: 'Processing',
  'no-show': 'No-show',
  cancel: 'Cancel booking',
  'reject-sample': 'Reject sample',
  assign: 'Assign me as collector',
  'en-route': 'Collector on the way',
  collected: 'Sample collected at home',
  'at-lab': 'Sample at the lab',
  failed: 'Visit failed',
};

/** Steps that need a reason. */
export const REASON_STEPS = new Set(['cancel', 'reject-sample', 'failed']);

/** Results can be issued once the sample is in. */
export const canIssueResults = (status: string) => ['SAMPLE_COLLECTED', 'PROCESSING', 'RESULT_READY'].includes(status);

/** "Bole, Woreda 03, near the post office". */
export function addressLabel(a: HomeAddress | null | undefined): string {
  if (!a) return '—';
  return [a.addressLine, a.subcity, a.woreda ? `Woreda ${a.woreda}` : null, a.city, a.landmark ? `near ${a.landmark}` : null].filter((x) => x && String(x).trim()).join(', ') || '—';
}

/** "09:00–11:00" in Addis Ababa time. */
export function windowLabel(start: string, end: string): string {
  const t = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Addis_Ababa', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
  return `${t(start)}–${t(end)}`;
}

/** The server's words for a refused lab change, else the fallback. */
export function labErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    const code = (error.details as { code?: string } | undefined)?.code;
    if (code === 'LOCATION_NOT_ON_MAP') return 'Set this location on the map first (Locations page); collectors leave from there.';
    if (code === 'NOT_A_LAB') return 'Only laboratories and diagnostic centres take lab bookings.';
    if (code === 'TOO_EARLY') return error.message || 'It is too early for that step.';
    if (error.code === 'PROVIDER_SUSPENDED') return 'Your facility is disabled by PharmaLink, so it cannot be changed. Contact PharmaLink support.';
    if (error.code === 'INVALID_APPOINTMENT_STATE') return 'This booking has moved on. The list has been refreshed.';
    return error.message || fallback;
  }
  return fallback;
}

const query = (params: Record<string, string | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
};

export function createFacilityLabService(request: SessionRequest) {
  return {
    async slots(range: { from?: string; to?: string; mode?: SlotMode } = {}): Promise<LabSlot[]> {
      return (await request<{ items: LabSlot[] }>(`/provider/diagnostics/slots${query(range)}`, { method: 'GET' })).items;
    },
    createSlots(form: SlotForm): Promise<{ created: number; alreadyThere: number }> {
      return request('/provider/diagnostics/slots', {
        method: 'POST',
        body: {
          locationId: form.locationId,
          mode: form.mode,
          fromDate: form.fromDate,
          toDate: form.toDate,
          weekdays: [...form.weekdays].sort(),
          startTime: form.startTime,
          endTime: form.endTime,
          intervalMinutes: Number(form.intervalMinutes),
          capacity: Number(form.capacity),
        },
      });
    },
    setBlocked(slotId: string, blocked: boolean): Promise<{ slotId: string; status: string }> {
      return request(`/provider/diagnostics/slots/${encodeURIComponent(slotId)}/${blocked ? 'block' : 'unblock'}`, { method: 'POST', body: {} });
    },
    removeSlot(slotId: string): Promise<{ removed: boolean }> {
      return request(`/provider/diagnostics/slots/${encodeURIComponent(slotId)}`, { method: 'DELETE' });
    },
    async bookings(range: { from?: string; to?: string; status?: string } = {}): Promise<LabBookingRow[]> {
      return (await request<{ items: LabBookingRow[] }>(`/provider/diagnostics/bookings${query(range)}`, { method: 'GET' })).items;
    },
    booking(bookingId: string): Promise<LabBookingDetail> {
      return request(`/provider/diagnostics/bookings/${encodeURIComponent(bookingId)}`, { method: 'GET' });
    },
    /** A centre step, a home step, or a step with a reason. */
    step(bookingId: string, step: string, reason?: string): Promise<LabBookingDetail> {
      const id = encodeURIComponent(bookingId);
      const home = ['assign', 'en-route', 'collected', 'at-lab', 'failed'].includes(step);
      const path = home ? `/provider/diagnostics/bookings/${id}/home/${step}` : `/provider/diagnostics/bookings/${id}/${step}`;
      return request(path, { method: 'POST', body: REASON_STEPS.has(step) ? { reason: (reason ?? '').trim() } : {} });
    },
    async uploadResultFile(bookingId: string, itemId: string, file: File, put: typeof fetch = (...args) => fetch(...args)): Promise<string> {
      const issued = await request<{ storageRef: string; upload: { url: string; method: 'PUT' | 'GET'; headers: Record<string, string> } }>(
        `/provider/diagnostics/bookings/${encodeURIComponent(bookingId)}/items/${encodeURIComponent(itemId)}/result/uploads`,
        { method: 'POST', body: { contentType: file.type, bytes: file.size } },
      );
      let stored: Response;
      try {
        stored = await put(issued.upload.url, { method: issued.upload.method, headers: { ...issued.upload.headers, 'Content-Type': file.type }, body: file });
      } catch {
        throw new ApiError(0, 'NETWORK_ERROR', 'The file could not be uploaded. Check the connection and try again.');
      }
      if (!stored.ok) throw new ApiError(stored.status, 'UPLOAD_FAILED', 'The file could not be uploaded. Try again.');
      return issued.storageRef;
    },
    issueResult(bookingId: string, itemId: string, input: { storageRef?: string; analytes: Analyte[] }): Promise<{ resultId: string; version: number; booking: LabBookingDetail }> {
      const analytes = input.analytes
        .filter((a) => a.name.trim())
        .map((a) => ({
          name: a.name.trim(),
          ...(a.value?.trim() ? { value: a.value.trim() } : {}),
          ...(a.unit?.trim() ? { unit: a.unit.trim() } : {}),
          ...(a.referenceRange?.trim() ? { referenceRange: a.referenceRange.trim() } : {}),
          ...(a.flag ? { flag: a.flag } : {}),
        }));
      return request(`/provider/diagnostics/bookings/${encodeURIComponent(bookingId)}/items/${encodeURIComponent(itemId)}/result`, {
        method: 'POST',
        body: { ...(input.storageRef ? { storageRef: input.storageRef } : {}), ...(analytes.length ? { analytes } : {}) },
      });
    },
    resultLink(bookingId: string, resultId: string): Promise<{ url: string; expiresAt: string; contentType: string }> {
      return request(`/provider/diagnostics/bookings/${encodeURIComponent(bookingId)}/results/${encodeURIComponent(resultId)}/link`, { method: 'POST', body: {} });
    },
    async homeVisits(input: { date?: string; mine?: boolean } = {}): Promise<HomeVisit[]> {
      return (await request<{ items: HomeVisit[] }>(`/provider/diagnostics/home-visits${query({ date: input.date, mine: input.mine ? 'true' : undefined })}`, { method: 'GET' })).items;
    },
  };
}

export const facilityLabService = createFacilityLabService(authService.request);
