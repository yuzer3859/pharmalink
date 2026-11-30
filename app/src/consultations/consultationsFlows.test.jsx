import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { MotionGlobalConfig } from 'framer-motion'
import App from '../App'
import { AuthProvider } from '../auth/AuthContext'
import { createApiClient } from '../auth/apiClient'
import { createAuthService } from '../auth/authService'
import { CatalogContext, createCatalogService } from '../catalog/catalogService'
import { DoctorsContext, createDoctorsService } from '../doctors/doctorsService'
import { createConsultationsService, fileProblem } from './consultationsService'
import { REFRESH_A, customer, fakeFetch, ok, tokens } from '../test/fakeBackend'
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

const APPOINTMENT = '11111111-1111-4111-8111-111111111111'
const SESSION = '22222222-2222-4222-8222-222222222222'
const DOCTOR = '33333333-3333-4333-8333-333333333333'
const MESSAGE = '44444444-4444-4444-8444-444444444444'
const UPLOAD = '55555555-5555-4555-8555-555555555555'
const CONSENT = '66666666-6666-4666-8666-666666666666'
const START = '2026-12-07T06:00:00.000Z'

const session = (over = {}) => ({
  sessionId: SESSION,
  appointmentId: APPOINTMENT,
  status: 'WAITING',
  role: 'PATIENT',
  scheduledStart: START,
  scheduledEnd: '2026-12-07T06:30:00.000Z',
  opensAt: '2026-12-07T05:45:00.000Z',
  startedAt: null,
  endedAt: null,
  doctor: { doctorId: DOCTOR, fullName: 'Dr. Selamawit Bekele', specialty: 'Dermatology' },
  canChat: true,
  canStart: false,
  canEnd: false,
  canPrescribe: false,
  video: { available: false },
  summary: null,
  ePrescriptions: [],
  ...over,
})

function renderApp(path, routes) {
  sessionStorage.setItem('pharmalink.customer.session', JSON.stringify({ refreshToken: REFRESH_A }))
  const backend = fakeFetch({
    'GET /catalog/categories': ok(categoryTree()),
    'POST /auth/token/refresh': ok(tokens('access-2', 'q'.repeat(40))),
    'GET /users/me': ok(customer),
    ...routes,
  })
  const api = createApiClient({ baseUrl: 'http://api.test', fetcher: backend.fetcher })
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider service={createAuthService({ api, storage: sessionStorage })}>
        <CatalogContext.Provider value={createCatalogService({ api })}>
          <DoctorsContext.Provider value={createDoctorsService({ api })}>
            <App />
          </DoctorsContext.Provider>
        </CatalogContext.Provider>
      </AuthProvider>
    </MemoryRouter>,
  )
  return backend
}

describe('consultations and health records in the app (Work 181)', () => {
  it('joins the consultation, reads and sends messages; says video is not available', async () => {
    const { callsTo } = renderApp(`/consultations/${APPOINTMENT}`, {
      [`POST /consultations/appointments/${APPOINTMENT}`]: ok(session()),
      [`POST /consultations/${SESSION}/join`]: ok(session()),
      [`GET /consultations/${SESSION}/messages`]: ok({ items: [{ messageId: MESSAGE, from: 'DOCTOR', mine: false, body: 'Hello, how can I help?', hasAttachment: false, sentAt: START }] }),
      [`POST /consultations/${SESSION}/messages`]: ok({ messageId: 'm2', from: 'PATIENT', mine: true, body: 'I have a rash', hasAttachment: false, sentAt: START }, 201),
    })
    expect(await screen.findByText('Hello, how can I help?')).toBeTruthy()
    expect(screen.getByText(/Video calls are not available yet/)).toBeTruthy()
    expect(callsTo(`POST /consultations/${SESSION}/join`)).toHaveLength(1)
    fireEvent.change(screen.getByPlaceholderText('Write a message'), { target: { value: ' I have a rash ' } })
    fireEvent.click(screen.getByRole('button', { name: /Send/ }))
    await waitFor(() => expect(callsTo(`POST /consultations/${SESSION}/messages`)[0]?.body).toEqual({ body: 'I have a rash' }))
  })

  it('joins the video call in a new tab when video is on (Work 191)', async () => {
    const tab = { opener: 'x', location: { href: '' }, close: vi.fn() }
    vi.spyOn(window, 'open').mockReturnValue(tab)
    const { callsTo } = renderApp(`/consultations/${APPOINTMENT}`, {
      [`POST /consultations/appointments/${APPOINTMENT}`]: ok(session({ video: { available: true, provider: 'jitsi' } })),
      [`POST /consultations/${SESSION}/join`]: ok(session({ video: { available: true, provider: 'jitsi' } })),
      [`GET /consultations/${SESSION}/messages`]: ok({ items: [] }),
      [`POST /consultations/${SESSION}/token`]: ok({ provider: 'jitsi', room: 'PharmaLink-abc', url: 'https://meet.example.org/PharmaLink-abc#x' }),
    })
    fireEvent.click(await screen.findByRole('button', { name: /Join video call/ }))
    await waitFor(() => expect(tab.location.href).toBe('https://meet.example.org/PharmaLink-abc#x'))
    expect(tab.opener).toBeNull()
    expect(callsTo(`POST /consultations/${SESSION}/token`)).toHaveLength(1)
  })

  it('shows the doctor’s summary and e-prescription after the end', async () => {
    renderApp(`/consultations/${APPOINTMENT}`, {
      [`POST /consultations/appointments/${APPOINTMENT}`]: ok(
        session({
          status: 'ENDED',
          canChat: false,
          summary: { diagnosis: 'Contact dermatitis', advice: 'Stop the new soap.', version: 1 },
          ePrescriptions: [{ ePrescriptionId: 'e1', prescriptionId: 'p1', issuedAt: START, validUntil: '2027-01-06T06:00:00.000Z', items: [{ catalogProductId: 'c1', productName: 'Hydrocortisone 1% cream', quantity: 1, refills: 0, instructions: 'Thin layer twice a day' }] }],
        }),
      ),
      [`GET /consultations/${SESSION}/messages`]: ok({ items: [] }),
    })
    expect(await screen.findByText('Contact dermatitis', { exact: false })).toBeTruthy()
    expect(screen.getByText(/Stop the new soap\./)).toBeTruthy()
    expect(screen.getByText('Hydrocortisone 1% cream')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Order these medicines' }).getAttribute('href')).toBe('/medicines')
    expect(screen.getByText('The consultation has ended.')).toBeTruthy()
  })

  it('a video appointment links to its consultation', async () => {
    renderApp('/appointments', {
      'GET /appointments': ok({
        items: [
          {
            appointmentId: APPOINTMENT,
            status: 'CONFIRMED',
            appointmentType: 'TELEMEDICINE',
            startsAt: START,
            endsAt: '2026-12-07T06:30:00.000Z',
            fee: 30000,
            currency: 'ETB',
            doctor: { doctorId: DOCTOR, fullName: 'Dr. Selamawit Bekele', specialty: 'Dermatology' },
            location: null,
            canChange: true,
            payAt: 'VISIT',
          },
        ],
      }),
    })
    expect((await screen.findByRole('link', { name: 'Open consultation' })).getAttribute('href')).toBe(`/consultations/${APPOINTMENT}`)
  })

  it('shows the timeline, opens a document through a logged link, and filters', async () => {
    const tab = { opener: 'x', location: { href: '' }, close: vi.fn() }
    vi.spyOn(window, 'open').mockReturnValue(tab)
    const { callsTo } = renderApp('/records', {
      'GET /records/timeline': ok({
        items: [
          { recordId: `consultation:${SESSION}`, type: 'CONSULT_NOTE', occurredAt: START, title: 'Dr. Selamawit Bekele', summary: 'Contact dermatitis', hasFile: false, details: { advice: 'Stop the new soap.' } },
          { recordId: `upload:${UPLOAD}`, type: 'UPLOADED_DOC', occurredAt: '2026-10-01T00:00:00.000Z', title: 'Discharge summary', summary: null, hasFile: true, details: {} },
        ],
      }),
      'POST /records/files/link': ok({ url: 'https://files.test/doc.pdf?sig=1', expiresAt: START, contentType: 'application/pdf' }),
    })
    expect(await screen.findByText('Discharge summary')).toBeTruthy()
    expect(screen.getByText(/Advice: Stop the new soap\./)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^Open$/ }))
    await waitFor(() => expect(tab.location.href).toBe('https://files.test/doc.pdf?sig=1'))
    expect(callsTo('POST /records/files/link')[0].body).toEqual({ recordId: `upload:${UPLOAD}` })
    fireEvent.click(screen.getByRole('button', { name: 'Lab results' }))
    await waitFor(() => expect(new URL(callsTo('GET /records/timeline').at(-1).url).searchParams.get('type')).toBe('DIAGNOSTIC_RESULT'))
  })

  it('shares chosen records with a doctor for a while, and stops sharing', async () => {
    const consent = { consentId: CONSENT, doctor: { doctorId: DOCTOR, fullName: 'Dr. Selamawit Bekele' }, recordTypes: ['CONSULT_NOTE', 'DIAGNOSTIC_RESULT'], status: 'ACTIVE', validUntil: '2026-12-14T06:00:00.000Z' }
    const { callsTo } = renderApp('/records', {
      'GET /records/timeline': ok({ items: [] }),
      'GET /records/consents': [ok({ items: [] }), ok({ items: [consent] }), ok({ items: [] })],
      'GET /records/access-log': ok({ items: [{ at: START, doctorName: 'Dr. Selamawit Bekele', accessType: 'VIEW', outcome: 'ALLOW' }] }),
      'GET /search/doctors': ok({ items: [{ doctorId: DOCTOR, fullName: 'Dr. Selamawit Bekele', specialty: 'Dermatology', practices: [], languages: [] }], total: 1, match: null, didYouMean: null }),
      'POST /records/consents': ok(consent, 201),
      [`POST /records/consents/${CONSENT}/revoke`]: ok({ revoked: true }),
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Sharing' }))
    fireEvent.change(await screen.findByLabelText('Find the doctor by name'), { target: { value: 'Selam' } })
    fireEvent.click(await screen.findByRole('button', { name: /Dr. Selamawit Bekele/ }))
    fireEvent.click(screen.getByRole('button', { name: '30 days' }))
    fireEvent.click(screen.getByRole('button', { name: /^Share$/ }))
    expect(await screen.findByText(/Shared\. The doctor can see these records/)).toBeTruthy()
    expect(callsTo('POST /records/consents')[0].body).toEqual({ doctorId: DOCTOR, recordTypes: ['CONSULT_NOTE', 'DIAGNOSTIC_RESULT'], days: 30 })
    expect(screen.getByText(/viewed/)).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: 'Stop sharing' }))
    expect(await screen.findByText('Sharing stopped.')).toBeTruthy()
  })

  it('checks files before upload and uploads a document to the signed address', async () => {
    expect(fileProblem(null)).toBe('records.problem.noFile')
    expect(fileProblem({ type: 'text/html', size: 1 })).toBe('records.problem.fileType')
    expect(fileProblem({ type: 'application/pdf', size: 11 * 1024 * 1024 })).toBe('records.problem.fileSize')
    const request = vi.fn(async (method, path) => (path === '/records/uploads' ? { storageRef: 'doc:health-record/u/1', upload: { url: 'https://files.test/put', method: 'PUT', headers: {} } } : { recordId: 'upload:x' }))
    const put = vi.fn(async () => ({ ok: true }))
    await createConsultationsService({ request, put }).addDocument({ file: { type: 'application/pdf', size: 100 }, title: ' Discharge summary ', occurredOn: '2026-10-01' })
    expect(put).toHaveBeenCalledWith('https://files.test/put', expect.objectContaining({ method: 'PUT' }))
    expect(request).toHaveBeenLastCalledWith('POST', '/records/documents', { storageRef: 'doc:health-record/u/1', title: 'Discharge summary', occurredOn: '2026-10-01' })
  })
})
