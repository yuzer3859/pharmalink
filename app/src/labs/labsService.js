import { useMemo } from 'react'
import { ApiError } from '../auth/apiClient'
import { useAuth } from '../auth/AuthContext'
import { t } from '../auth/strings'
import { isUuid } from '../catalog/catalogService'

// Work 176: lab tests (Module 11) in the customer app — booking tests at a lab's centre or a home
// collection, the customer's lab bookings, cancelling, and results. A result file opens only
// through a short-lived link the server issues and logs; the app never stores it.

export const LAB_TYPES = ['LAB', 'DIAGNOSTIC_CENTER']
/** Tests a collector can take at home (imaging needs the centre). */
export const HOME_COLLECTABLE = ['LAB_TEST', 'SCREENING_PACKAGE']
export const MAX_TESTS = 10

const isRecord = (value) => typeof value === 'object' && value !== null
const malformed = () => new ApiError(0, 'MALFORMED_RESPONSE', t('common.unexpected'))

function readBooking(item) {
  if (!isRecord(item) || !isUuid(item.bookingId) || typeof item.status !== 'string' || !Array.isArray(item.items)) throw malformed()
  return item
}

/** What a booking request is missing, as a message key, or null. */
export function bookingProblem({ serviceIds, slotId, mode, addressId, needsPrep, prepAcknowledged }) {
  if (!Array.isArray(serviceIds) || serviceIds.length === 0) return 'labs.problem.tests'
  if (serviceIds.length > MAX_TESTS) return 'labs.problem.tooManyTests'
  if (!isUuid(slotId)) return 'labs.problem.time'
  if (mode === 'HOME_COLLECTION' && !isUuid(addressId)) return 'labs.problem.address'
  if (needsPrep && prepAcknowledged !== true) return 'labs.problem.prep'
  return null
}

export function createLabBookingsService({ request }) {
  return {
    async book({ providerId, serviceIds, slotId, mode, addressId, prepAcknowledged, notes }) {
      if (!isUuid(providerId) || !isUuid(slotId)) throw new ApiError(409, 'SLOT_UNAVAILABLE', t('labs.slotGone'))
      const body = { providerId, serviceIds: [...new Set(serviceIds)].filter(isUuid), slotId }
      if (prepAcknowledged === true) body.prepAcknowledged = true
      if (typeof notes === 'string' && notes.trim()) body.notes = notes.trim().slice(0, 1000)
      if (mode === 'HOME_COLLECTION' && isUuid(addressId)) body.addressId = addressId
      return readBooking(await request('POST', '/diagnostics/bookings', body))
    },
    async mine(scope = 'upcoming') {
      const data = await request('GET', `/diagnostics/bookings?scope=${scope === 'past' ? 'past' : 'upcoming'}`)
      if (!isRecord(data) || !Array.isArray(data.items)) throw malformed()
      return data.items.map(readBooking)
    },
    async booking(bookingId) {
      if (!isUuid(bookingId)) throw new ApiError(404, 'NOT_FOUND', t('common.notFound'))
      return readBooking(await request('GET', `/diagnostics/bookings/${bookingId}`))
    },
    async cancel(bookingId, reason) {
      if (!isUuid(bookingId)) throw new ApiError(404, 'NOT_FOUND', t('common.notFound'))
      return readBooking(await request('POST', `/diagnostics/bookings/${bookingId}/cancel`, typeof reason === 'string' && reason.trim() ? { reason: reason.trim().slice(0, 500) } : {}))
    },
    async results(bookingId) {
      if (!isUuid(bookingId)) throw new ApiError(404, 'NOT_FOUND', t('common.notFound'))
      const data = await request('GET', `/diagnostics/bookings/${bookingId}/results`)
      if (!isRecord(data) || !Array.isArray(data.items)) throw malformed()
      return data
    },
    /** A short-lived, logged link to a result file. */
    async resultLink(bookingId, resultId) {
      if (!isUuid(bookingId) || !isUuid(resultId)) throw new ApiError(404, 'NOT_FOUND', t('common.notFound'))
      const data = await request('POST', `/diagnostics/bookings/${bookingId}/results/${resultId}/link`, {})
      if (!isRecord(data) || typeof data.url !== 'string' || !/^https?:\/\//i.test(data.url)) throw malformed()
      return data
    },
    async addresses() {
      const data = await request('GET', '/addresses')
      const list = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : null
      if (!list) throw malformed()
      return list
    },
  }
}

export function useLabBookings() {
  const { request } = useAuth()
  return useMemo(() => createLabBookingsService({ request }), [request])
}

/** What went wrong with a lab booking change, in the customer's language where we know the case. */
export function labError(error) {
  const code = error?.details?.code
  switch (error?.code) {
    case 'SLOT_UNAVAILABLE':
      return t('labs.slotGone')
    case 'PREP_NOT_ACKNOWLEDGED':
      return t('labs.problem.prep')
    case 'CANCELLATION_WINDOW_CLOSED':
      return t('labs.tooLate')
    case 'NETWORK_ERROR':
      return t('error.network')
    case 'BUSINESS_RULE_VIOLATION':
      if (code === 'OUTSIDE_HOME_AREA') return t('labs.outsideArea')
      if (code === 'ADDRESS_NOT_ON_MAP') return t('labs.addressNoMap')
      if (code === 'NOT_HOME_COLLECTABLE') return t('labs.notAtHome')
      if (code === 'TOO_MANY_BOOKINGS') return t('labs.tooMany')
      return error.message || t('common.unexpected')
    default:
      return t('common.unexpected')
  }
}

/** Badge tones for lab booking statuses. */
export const LAB_TONES = {
  CONFIRMED: 'success',
  CHECKED_IN: 'info',
  SAMPLE_COLLECTED: 'info',
  PROCESSING: 'info',
  RESULT_READY: 'brand',
  COMPLETED: 'neutral',
  CANCELLED: 'danger',
  NO_SHOW: 'warning',
  SAMPLE_REJECTED: 'danger',
}
