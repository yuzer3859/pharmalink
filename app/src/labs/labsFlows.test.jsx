import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { MotionGlobalConfig } from 'framer-motion'
import App from '../App'
import { AuthProvider } from '../auth/AuthContext'
import { createApiClient } from '../auth/apiClient'
import { createAuthService } from '../auth/authService'
import { CatalogContext, createCatalogService } from '../catalog/catalogService'
import { CareContext, createCareService } from '../care/careService'
import { DoctorsContext, createDoctorsService } from '../doctors/doctorsService'
import { bookingProblem } from './labsService'
import { REFRESH_A, customer, fail, fakeFetch, ok, tokens } from '../test/fakeBackend'
import { categoryTree } from '../test/catalogFixtures'

beforeAll(() => {
  MotionGlobalConfig.skipAnimations = true
})

beforeEach(() => {
  sessionStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

const LAB = '22222222-2222-4222-8222-222222222222'
const CBC = '33333333-3333-4333-8333-333333333333'
const XRAY = '44444444-4444-4444-8444-444444444444'
const SLOT = '55555555-5555-4555-8555-555555555555'
const HOME_SLOT = '66666666-6666-4666-8666-666666666666'
const BOOKING = '77777777-7777-4777-8777-777777777777'
const ADDRESS = '88888888-8888-4888-8888-888888888888'
const RESULT = '99999999-9999-4999-8999-999999999999'
const START = '2026-12-07T06:00:00.000Z' // Mon 7 Dec, 09:00 in Addis Ababa
const SLOTS = `GET /diagnostics/providers/${LAB}/slots`

const lab = {
  providerId: LAB,
  type: 'LAB',
  displayName: 'Bethel Medical Laboratory',
  nameAm: null,
  locations: [{ locationId: 'loc-1', name: 'Bole branch', city: 'Addis Ababa', lat: 9.01, lng: 38.76, hours: [], facilities: [], emergencyAvailability: 'NONE' }],
  departments: [],
  services: [
    { serviceId: CBC, type: 'LAB_TEST', name: 'Complete blood count', price: 25000, currency: 'ETB', preparationInstructions: 'Fast for 8 hours.', locationId: null },
    { serviceId: XRAY, type: 'IMAGING', name: 'Chest X-ray', price: 60000, currency: 'ETB', preparationInstructions: null, locationId: null },
  ],
}
const centreSlot = { slotId: SLOT, mode: 'AT_CENTER', startAt: START, endAt: '2026-12-07T06:30:00.000Z', placesLeft: 2, location: { locationId: 'loc-1', name: 'Bole branch' } }
const homeSlot = { slotId: HOME_SLOT, mode: 'HOME_COLLECTION', startAt: START, endAt: '2026-12-07T08:00:00.000Z', placesLeft: 1, location: { locationId: 'loc-1', name: 'Bole branch' } }
const booking = (over = {}) => ({
  bookingId: BOOKING,
  bookingNumber: 'LAB-261207-000001',
  status: 'CONFIRMED',
  fulfillmentMode: 'AT_CENTER',
  scheduledAt: START,
  totalPrice: 25000,
  currency: 'ETB',
  cancelReason: null,
  items: [{ itemId: 'i-1', name: 'Complete blood count', status: 'PENDING' }],
  provider: { providerId: LAB, name: 'Bethel Medical Laboratory', type: 'LAB' },
  location: { locationId: 'loc-1', name: 'Bole branch', city: 'Addis Ababa' },
  homeCollection: null,
  homeAddress: null,
  canCancel: true,
  payAt: 'CENTER',
  ...over,
})

function renderApp(path, routes, { signedIn = false } = {}) {
  if (signedIn) sessionStorage.setItem('pharmalink.customer.session', JSON.stringify({ refreshToken: REFRESH_A }))
  const backend = fakeFetch({
    'GET /catalog/categories': ok(categoryTree()),
    [`GET /providers/${LAB}/doctors`]: ok({ items: [] }),
    ...(signedIn ? { 'POST /auth/token/refresh': ok(tokens('access-2', 'q'.repeat(40))), 'GET /users/me': ok(customer) } : {}),
    ...routes,
  })
  const api = createApiClient({ baseUrl: 'http://api.test', fetcher: backend.fetcher })
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider service={createAuthService({ api, storage: sessionStorage })}>
        <CatalogContext.Provider value={createCatalogService({ api })}>
          <CareContext.Provider value={createCareService({ api })}>
            <DoctorsContext.Provider value={createDoctorsService({ api })}>
              <App />
            </DoctorsContext.Provider>
          </CareContext.Provider>
        </CatalogContext.Provider>
      </AuthProvider>
    </MemoryRouter>,
  )
  return backend
}

const params = (call) => Object.fromEntries(new URL(call.url).searchParams)

describe('lab tests in the app (Work 176)', () => {
  it('a lab’s page leads to booking its tests', async () => {
    renderApp(`/care/${LAB}`, { [`GET /providers/${LAB}`]: ok(lab) })
    expect((await screen.findByRole('link', { name: /Book tests/ })).getAttribute('href')).toBe(`/care/${LAB}/book`)
  })

  it('books a test at the centre with preparation confirmed', async () => {
    const { callsTo } = renderApp(
      `/care/${LAB}/book`,
      {
        [`GET /providers/${LAB}`]: ok(lab),
        [SLOTS]: ok({ items: [centreSlot] }),
        'POST /diagnostics/bookings': ok(booking(), 201),
        'GET /diagnostics/bookings': ok({ items: [booking()] }),
      },
      { signedIn: true },
    )
    fireEvent.click(await screen.findByRole('checkbox', { name: /Complete blood count/ }))
    fireEvent.click(await screen.findByRole('button', { name: /09:00/ }))
    expect(screen.getByText('Confirm that you have read how to prepare for these tests.')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Book these tests/ }).disabled).toBe(true)
    fireEvent.click(screen.getByRole('checkbox', { name: /I have read how to prepare for Complete blood count/ }))
    fireEvent.change(screen.getByLabelText(/A note for the lab/), { target: { value: 'Morning please' } })
    fireEvent.click(screen.getByRole('button', { name: /Book these tests/ }))
    expect(await screen.findByText('Your tests are booked. We sent you the details.')).toBeTruthy()
    expect(callsTo('POST /diagnostics/bookings')[0].body).toEqual({ providerId: LAB, serviceIds: [CBC], slotId: SLOT, prepAcknowledged: true, notes: 'Morning please' })
    expect(await screen.findByText(/paid at the centre/)).toBeTruthy()
  })

  it('books a home collection with a saved address; imaging stays at the centre', async () => {
    const { callsTo } = renderApp(
      `/care/${LAB}/book`,
      {
        [`GET /providers/${LAB}`]: ok(lab),
        [SLOTS]: (req) => ok({ items: params(req).mode === 'HOME_COLLECTION' ? [homeSlot] : [centreSlot] }),
        'GET /addresses': ok([{ id: ADDRESS, addressLine: 'Kazanchis, Bldg 4', city: 'Addis Ababa', lat: 9.01, lng: 38.76, isDefault: true }]),
        'POST /diagnostics/bookings': ok(booking({ fulfillmentMode: 'HOME_COLLECTION', payAt: 'COLLECTOR' }), 201),
        'GET /diagnostics/bookings': ok({ items: [] }),
      },
      { signedIn: true },
    )
    fireEvent.click(await screen.findByRole('checkbox', { name: /Chest X-ray/ }))
    expect(screen.queryByRole('button', { name: 'Home collection' })).toBeNull()
    fireEvent.click(screen.getByRole('checkbox', { name: /Chest X-ray/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Complete blood count/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Home collection' }))
    await waitFor(() => expect(params(callsTo(SLOTS).at(-1))).toMatchObject({ mode: 'HOME_COLLECTION' }))
    fireEvent.click(await screen.findByRole('button', { name: /09:00–11:00/ }))
    expect(await screen.findByRole('radio', { name: /Kazanchis, Bldg 4/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: /I have read how to prepare/ }))
    expect(screen.getByText('You pay the collector at the visit. No payment is taken now.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Book these tests/ }))
    await screen.findByText('Your tests are booked. We sent you the details.')
    expect(callsTo('POST /diagnostics/bookings')[0].body).toEqual({ providerId: LAB, serviceIds: [CBC], slotId: HOME_SLOT, prepAcknowledged: true, addressId: ADDRESS })
  })

  it('says when the address is out of the lab’s area', async () => {
    renderApp(
      `/care/${LAB}/book`,
      {
        [`GET /providers/${LAB}`]: ok({ ...lab, services: [{ ...lab.services[0], preparationInstructions: null }] }),
        [SLOTS]: ok({ items: [homeSlot] }),
        'GET /addresses': ok([{ id: ADDRESS, addressLine: 'Adama', city: 'Adama', lat: 8.54, lng: 39.27 }]),
        'POST /diagnostics/bookings': fail(422, 'BUSINESS_RULE_VIOLATION', 'far', { code: 'OUTSIDE_HOME_AREA' }),
      },
      { signedIn: true },
    )
    fireEvent.click(await screen.findByRole('checkbox', { name: /Complete blood count/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Home collection' }))
    fireEvent.click(await screen.findByRole('button', { name: /09:00–11:00/ }))
    await screen.findByRole('radio', { name: /Adama/ })
    fireEvent.click(screen.getByRole('button', { name: /Book these tests/ }))
    expect(await screen.findByText(/too far/)).toBeTruthy()
  })

  it('lists my lab tests with the home visit and cancels one', async () => {
    const home = booking({
      fulfillmentMode: 'HOME_COLLECTION',
      payAt: 'COLLECTOR',
      homeCollection: { status: 'COLLECTOR_ASSIGNED', windowStart: START, windowEnd: '2026-12-07T08:00:00.000Z', failReason: null },
    })
    const { callsTo } = renderApp(
      '/lab-tests',
      {
        'GET /diagnostics/bookings': [ok({ items: [home] }), ok({ items: [] })],
        [`POST /diagnostics/bookings/${BOOKING}/cancel`]: ok(booking({ status: 'CANCELLED', canCancel: false })),
      },
      { signedIn: true },
    )
    expect(await screen.findByText(/Home collection · Collector assigned/)).toBeTruthy()
    expect(screen.getByText(/09:00–11:00/)).toBeTruthy()
    expect(screen.getByText(/paid to the collector/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.change(screen.getByLabelText(/Why\?/), { target: { value: 'Travelling' } })
    fireEvent.click(screen.getByRole('button', { name: 'Yes, cancel' }))
    expect(await screen.findByText('Your lab booking is cancelled.')).toBeTruthy()
    expect(callsTo(`POST /diagnostics/bookings/${BOOKING}/cancel`)[0].body).toEqual({ reason: 'Travelling' })
  })

  it('shows results with flags, says when corrected, and opens the report through a logged link', async () => {
    const tab = { opener: 'x', location: { href: '' }, close: vi.fn() }
    vi.spyOn(window, 'open').mockReturnValue(tab)
    const { callsTo } = renderApp(
      `/lab-tests/${BOOKING}`,
      {
        [`GET /diagnostics/bookings/${BOOKING}`]: ok(booking({ status: 'RESULT_READY' })),
        [`GET /diagnostics/bookings/${BOOKING}/results`]: ok({
          bookingId: BOOKING,
          status: 'RESULT_READY',
          items: [
            { itemId: 'i-1', name: 'Complete blood count', status: 'RESULT_READY', result: { resultId: RESULT, version: 2, corrected: true, hasFile: true, analytes: [{ name: 'Haemoglobin', value: '11.2', unit: 'g/dL', referenceRange: '12–16', flag: 'LOW' }] } },
            { itemId: 'i-2', name: 'Lipid profile', status: 'PROCESSING', result: null },
          ],
        }),
        [`POST /diagnostics/bookings/${BOOKING}/results/${RESULT}/link`]: ok({ url: 'https://files.test/report.pdf?sig=1', expiresAt: '2026-12-07T09:05:00.000Z', contentType: 'application/pdf' }),
      },
      { signedIn: true },
    )
    expect(await screen.findByText('Haemoglobin')).toBeTruthy()
    expect(screen.getByText('11.2 g/dL')).toBeTruthy()
    expect(screen.getByText('low')).toBeTruthy()
    expect(screen.getByText('12–16')).toBeTruthy()
    expect(screen.getByText('Corrected')).toBeTruthy()
    expect(screen.getByText('Not ready yet. We will let you know.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Open the lab report/ }))
    await waitFor(() => expect(tab.location.href).toBe('https://files.test/report.pdf?sig=1'))
    expect(tab.opener).toBeNull()
    expect(callsTo(`POST /diagnostics/bookings/${BOOKING}/results/${RESULT}/link`)).toHaveLength(1)
  })

  it('names what a booking still needs', () => {
    expect(bookingProblem({ serviceIds: [], slotId: SLOT })).toBe('labs.problem.tests')
    expect(bookingProblem({ serviceIds: [CBC], slotId: null })).toBe('labs.problem.time')
    expect(bookingProblem({ serviceIds: [CBC], slotId: SLOT, mode: 'HOME_COLLECTION', addressId: '' })).toBe('labs.problem.address')
    expect(bookingProblem({ serviceIds: [CBC], slotId: SLOT, needsPrep: true, prepAcknowledged: false })).toBe('labs.problem.prep')
    expect(bookingProblem({ serviceIds: [CBC], slotId: SLOT, mode: 'HOME_COLLECTION', addressId: ADDRESS })).toBeNull()
  })
})
