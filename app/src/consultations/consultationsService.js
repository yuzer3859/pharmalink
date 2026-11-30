import { useMemo } from 'react'
import { ApiError } from '../auth/apiClient'
import { useAuth } from '../auth/AuthContext'
import { t } from '../auth/strings'
import { isUuid } from '../catalog/catalogService'

// Work 181: online consultations and health records (Module 12) in the customer app. Everything
// here needs the signed-in customer. Files go up through a signed upload and open through a
// short-lived link the server logs; the app never keeps them.

export const RECORD_TYPES = ['APPOINTMENT', 'CONSULT_NOTE', 'E_PRESCRIPTION', 'DIAGNOSTIC_RESULT', 'UPLOADED_DOC']
export const SHAREABLE = ['CONSULT_NOTE', 'E_PRESCRIPTION', 'DIAGNOSTIC_RESULT', 'UPLOADED_DOC', 'APPOINTMENT']
export const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png']
export const MAX_FILE_BYTES = 10 * 1024 * 1024
export const SHARE_DAYS = [1, 7, 30, 90]

const isRecord = (value) => typeof value === 'object' && value !== null
const malformed = () => new ApiError(0, 'MALFORMED_RESPONSE', t('common.unexpected'))
const notFound = () => new ApiError(404, 'NOT_FOUND', t('common.notFound'))
const RECORD_ID = /^(upload|lab-result):[0-9a-f-]{36}$/

/** What is wrong with a file before it is uploaded, as a message key, or null. */
export function fileProblem(file) {
  if (!file) return 'records.problem.noFile'
  if (!FILE_TYPES.includes(file.type)) return 'records.problem.fileType'
  if (file.size > MAX_FILE_BYTES) return 'records.problem.fileSize'
  return null
}

async function putFile(issued, file, put) {
  let stored
  try {
    stored = await put(issued.upload.url, { method: issued.upload.method ?? 'PUT', headers: { ...(issued.upload.headers ?? {}), 'Content-Type': file.type }, body: file })
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', t('error.network'))
  }
  if (!stored.ok) throw new ApiError(stored.status, 'UPLOAD_FAILED', t('records.problem.uploadFailed'))
  return issued.storageRef
}

function readSession(data) {
  if (!isRecord(data) || !isUuid(data.sessionId) || typeof data.status !== 'string') throw malformed()
  return { ...data, ePrescriptions: Array.isArray(data.ePrescriptions) ? data.ePrescriptions : [] }
}

export function createConsultationsService({ request, put = (...args) => fetch(...args) }) {
  const base = (sessionId) => `/consultations/${sessionId}`
  return {
    async open(appointmentId) {
      if (!isUuid(appointmentId)) throw notFound()
      return readSession(await request('POST', `/consultations/appointments/${appointmentId}`, {}))
    },
    async join(sessionId) {
      if (!isUuid(sessionId)) throw notFound()
      return readSession(await request('POST', `${base(sessionId)}/join`, {}))
    },
    async messages(sessionId) {
      const data = await request('GET', `${base(sessionId)}/messages`)
      if (!isRecord(data) || !Array.isArray(data.items)) throw malformed()
      return data.items
    },
    async send(sessionId, { body, file } = {}) {
      let attachmentRef
      if (file) {
        const problem = fileProblem(file)
        if (problem) throw new ApiError(400, 'VALIDATION_ERROR', t(problem))
        const issued = await request('POST', `${base(sessionId)}/attachments/uploads`, { contentType: file.type, bytes: file.size })
        attachmentRef = await putFile(issued, file, put)
      }
      const text = typeof body === 'string' ? body.trim().slice(0, 2000) : ''
      return request('POST', `${base(sessionId)}/messages`, { ...(text ? { body: text } : {}), ...(attachmentRef ? { attachmentRef } : {}) })
    },
    /** Work 191: the consultation's video room link (opened in a new tab). */
    async videoLink(sessionId) {
      if (!isUuid(sessionId)) throw notFound()
      const data = await request('POST', `${base(sessionId)}/token`, {})
      if (!isRecord(data) || typeof data.url !== 'string' || !/^https:\/\//i.test(data.url)) throw malformed()
      return data
    },
    async attachmentLink(sessionId, messageId) {
      if (!isUuid(sessionId) || !isUuid(messageId)) throw notFound()
      const data = await request('POST', `${base(sessionId)}/messages/${messageId}/attachment-link`, {})
      if (!isRecord(data) || typeof data.url !== 'string' || !/^https?:\/\//i.test(data.url)) throw malformed()
      return data
    },

    // --- Health records ---
    async timeline(type) {
      const data = await request('GET', `/records/timeline${RECORD_TYPES.includes(type) ? `?type=${type}` : ''}`)
      if (!isRecord(data) || !Array.isArray(data.items)) throw malformed()
      return data.items
    },
    async addDocument({ file, title, occurredOn }) {
      const problem = fileProblem(file)
      if (problem) throw new ApiError(400, 'VALIDATION_ERROR', t(problem))
      const name = typeof title === 'string' ? title.trim().slice(0, 160) : ''
      if (name.length < 2) throw new ApiError(400, 'VALIDATION_ERROR', t('records.problem.title'))
      const issued = await request('POST', '/records/uploads', { contentType: file.type, bytes: file.size })
      const storageRef = await putFile(issued, file, put)
      return request('POST', '/records/documents', { storageRef, title: name, ...(/^\d{4}-\d{2}-\d{2}$/.test(occurredOn ?? '') ? { occurredOn } : {}) })
    },
    async removeDocument(recordId) {
      const id = typeof recordId === 'string' ? recordId.replace(/^upload:/, '') : ''
      if (!isUuid(id)) throw notFound()
      return request('DELETE', `/records/documents/${id}`)
    },
    async fileLink(recordId) {
      if (!RECORD_ID.test(recordId ?? '')) throw notFound()
      const data = await request('POST', '/records/files/link', { recordId })
      if (!isRecord(data) || typeof data.url !== 'string' || !/^https?:\/\//i.test(data.url)) throw malformed()
      return data
    },
    async consents() {
      const data = await request('GET', '/records/consents')
      if (!isRecord(data) || !Array.isArray(data.items)) throw malformed()
      return data.items
    },
    async share({ doctorId, recordTypes, days }) {
      if (!isUuid(doctorId)) throw new ApiError(400, 'VALIDATION_ERROR', t('records.problem.doctor'))
      const types = (recordTypes ?? []).filter((x) => SHAREABLE.includes(x))
      if (types.length === 0) throw new ApiError(400, 'VALIDATION_ERROR', t('records.problem.types'))
      return request('POST', '/records/consents', { doctorId, recordTypes: [...new Set(types)], days: SHARE_DAYS.includes(days) ? days : 7 })
    },
    async revoke(consentId) {
      if (!isUuid(consentId)) throw notFound()
      return request('POST', `/records/consents/${consentId}/revoke`, {})
    },
    async accessLog() {
      const data = await request('GET', '/records/access-log')
      if (!isRecord(data) || !Array.isArray(data.items)) throw malformed()
      return data.items
    },
    async dataRequests() {
      const data = await request('GET', '/records/data-requests')
      if (!isRecord(data) || !Array.isArray(data.items)) throw malformed()
      return data.items
    },
    async requestData(type, note) {
      if (type !== 'EXPORT' && type !== 'DELETE') throw new ApiError(400, 'VALIDATION_ERROR', t('common.unexpected'))
      return request('POST', '/records/data-requests', { type, ...(typeof note === 'string' && note.trim() ? { note: note.trim().slice(0, 1000) } : {}) })
    },
  }
}

export function useConsultations() {
  const { request } = useAuth()
  return useMemo(() => createConsultationsService({ request }), [request])
}

/** What went wrong, in the customer's language where we know the case. */
export function consultationError(error) {
  if (error?.details?.code === 'NOT_OPEN_YET') return t('consult.notOpenYet')
  if (error?.code === 'SESSION_NOT_ACTIVE') return t('consult.closed')
  if (error?.code === 'NETWORK_ERROR') return t('error.network')
  if (error?.code === 'VALIDATION_ERROR' && error.message) return error.message
  if (error?.code === 'CONFLICT' || error?.status === 409) return error.message || t('common.unexpected')
  return t('common.unexpected')
}

/** Opens a short-lived link in a new tab opened on the tap (so it is not blocked). */
export async function openLink(getLink) {
  const tab = window.open('', '_blank')
  try {
    const link = await getLink()
    if (tab) {
      tab.opener = null
      tab.location.href = link.url
    } else {
      window.location.assign(link.url)
    }
  } catch (error) {
    tab?.close()
    throw error
  }
}
