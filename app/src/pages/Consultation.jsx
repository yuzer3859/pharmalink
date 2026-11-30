import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, MessagesSquare, Paperclip, Pill, Send, Video } from 'lucide-react'
import { Badge, Button, Card, Skeleton } from '../components/ui'
import { PageHero } from '../components/PageHero'
import { PAGE_PICTURES } from '../catalog/images'
import { doctorPhotoUrl, localDayLabel, localTime } from '../doctors/doctorsService'
import { consultationError, openLink, useConsultations } from '../consultations/consultationsService'
import { t, useLanguage } from '../auth/strings'

const POLL_MS = 4000
const TONES = { SCHEDULED: 'neutral', WAITING: 'info', IN_PROGRESS: 'success', ENDED: 'neutral', CANCELLED: 'danger' }

/**
 * Work 181: an online consultation for a video appointment (Works 177–178). The room opens 15
 * minutes before: the customer joins and chats with the doctor, sharing photos and documents.
 * Video is not available yet, so it runs as chat. After the end the doctor's diagnosis and advice
 * are shown, with any e-prescription — already in the customer's prescriptions, ready to order.
 */
export default function Consultation() {
  const { appointmentId } = useParams()
  const consultations = useConsultations()
  const language = useLanguage()
  const [session, setSession] = useState({ status: 'loading', data: null })
  const [messages, setMessages] = useState([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(null)
  const fileInput = useRef(null)
  const joined = useRef(false)

  const load = useCallback(async () => {
    try {
      let data = await consultations.open(appointmentId)
      if (!joined.current && data.canChat) {
        joined.current = true
        data = await consultations.join(data.sessionId).catch(() => data)
      }
      setSession({ status: 'ready', data })
      return data
    } catch (error) {
      setSession({ status: error?.status === 404 ? 'missing' : error?.details?.code === 'NOT_TELEMEDICINE' ? 'inPerson' : 'error', data: null })
      return null
    }
  }, [consultations, appointmentId])

  useEffect(() => {
    load()
  }, [load])

  const s = session.data
  // Poll the chat while it is open, and the session (to notice start and end) every few rounds.
  useEffect(() => {
    if (!s) return undefined
    let live = true
    let round = 0
    const tick = async () => {
      try {
        const items = await consultations.messages(s.sessionId)
        if (live) setMessages(items)
      } catch {
        // A missed poll is retried on the next one.
      }
      round += 1
      if (round % 4 === 0 && live) load()
    }
    tick()
    const open = s.canChat || s.status === 'SCHEDULED' || s.status === 'WAITING'
    const id = open ? setInterval(tick, POLL_MS) : null
    return () => {
      live = false
      if (id) clearInterval(id)
    }
  }, [consultations, s?.sessionId, s?.canChat, s?.status, load]) // eslint-disable-line react-hooks/exhaustive-deps

  async function send(file) {
    setBusy(true)
    setProblem(null)
    try {
      await consultations.send(s.sessionId, file ? { file } : { body: text })
      if (!file) setText('')
      setMessages(await consultations.messages(s.sessionId))
    } catch (error) {
      setProblem(consultationError(error))
    } finally {
      setBusy(false)
    }
  }

  async function joinVideo() {
    setProblem(null)
    try {
      await openLink(() => consultations.videoLink(s.sessionId))
    } catch (error) {
      setProblem(consultationError(error))
    }
  }

  async function openFile(messageId) {
    setProblem(null)
    try {
      await openLink(() => consultations.attachmentLink(s.sessionId, messageId))
    } catch (error) {
      setProblem(consultationError(error))
    }
  }

  const back = (
    <Link to="/appointments" className="inline-flex items-center gap-1 text-caption font-semibold text-brand-600">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" /> {t('appointments.title')}
    </Link>
  )
  if (session.status === 'loading') return <div className="space-y-4">{back}<Skeleton className="h-40" /><Skeleton className="h-64" /></div>
  if (session.status !== 'ready') {
    return (
      <div className="space-y-4">
        {back}
        <Card className="p-8 text-center text-body text-fg">{t(session.status === 'missing' ? 'consult.missing' : session.status === 'inPerson' ? 'consult.inPerson' : 'search.unavailable')}</Card>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {back}
      <PageHero icon={MessagesSquare} image={doctorPhotoUrl(s.doctor.photoPath)} title={s.doctor.fullName} subtitle={`${localDayLabel(s.scheduledStart, language)}, ${localTime(s.scheduledStart)}–${localTime(s.scheduledEnd)}`} pictures={PAGE_PICTURES.doctors}>
        <Badge tone={TONES[s.status] ?? 'neutral'}>{t(`consult.status.${s.status}`)}</Badge>
      </PageHero>

      {s.video?.available ? (
        // Work 191: a video room for this consultation, while the room is open.
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-brand-500/10 px-4 py-3">
          <Video className="h-5 w-5 shrink-0 text-brand-600" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-caption text-fg">{t(s.canChat ? 'consult.videoHint' : 'consult.videoLater')}</p>
          {s.canChat && <Button size="sm" onClick={joinVideo}><Video className="h-4 w-4" aria-hidden="true" /> {t('consult.joinVideo')}</Button>}
        </div>
      ) : (
        <p className="flex items-start gap-2 rounded-2xl bg-info/10 px-4 py-3 text-caption text-fg">
          <Video className="mt-0.5 h-4 w-4 shrink-0 text-info" aria-hidden="true" /> {t('consult.noVideo')}
        </p>
      )}

      {s.summary && (
        <Card className="space-y-2 p-5">
          <h2 className="font-display text-h3 text-fg">{t('consult.summary')}</h2>
          {s.summary.diagnosis && <p className="text-body text-fg"><span className="font-semibold">{t('consult.diagnosis')}:</span> {s.summary.diagnosis}</p>}
          {s.summary.advice && <p className="whitespace-pre-wrap text-body text-fg"><span className="font-semibold">{t('consult.advice')}:</span> {s.summary.advice}</p>}
          {s.summary.version > 1 && <Badge tone="info">{t('labs.corrected')}</Badge>}
        </Card>
      )}

      {s.ePrescriptions.length > 0 && (
        <Card className="space-y-3 p-5">
          <h2 className="flex items-center gap-2 font-display text-h3 text-fg"><Pill className="h-5 w-5 text-brand-600" aria-hidden="true" /> {t('consult.prescriptions')}</h2>
          {s.ePrescriptions.map((e) => (
            <div key={e.ePrescriptionId} className="space-y-1 rounded-xl bg-surface-2 p-3">
              {e.items.map((i) => (
                <p key={i.catalogProductId} className="text-body text-fg">
                  <span className="font-semibold">{i.productName}</span> × {i.quantity}{i.refills ? ` (+${i.refills})` : ''} — {i.instructions}
                </p>
              ))}
              {e.validUntil && <p className="text-caption text-muted">{t('consult.validUntil', { date: localDayLabel(e.validUntil, language) })}</p>}
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button as={Link} to="/medicines" size="sm">{t('consult.orderMedicines')}</Button>
            <Button as={Link} to="/prescriptions" variant="secondary" size="sm">{t('layout.nav.prescriptions')}</Button>
          </div>
        </Card>
      )}

      <section className="space-y-3" aria-labelledby="chat">
        <h2 id="chat" className="font-display text-h3 text-fg">{t('consult.chat')}</h2>
        <Card className="space-y-2 p-4" aria-live="polite">
          {messages.length === 0 && <p className="text-caption text-muted">{t(s.canChat ? 'consult.noMessages' : 'consult.notOpenYet')}</p>}
          {messages.map((m) => (
            <div key={m.messageId} className={`flex ${m.mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[80%] rounded-2xl px-3 py-2 ${m.mine ? 'bg-brand-500 text-white' : 'bg-surface-2 text-fg'}`}>
                {m.body && <p className="whitespace-pre-wrap text-body">{m.body}</p>}
                {m.hasAttachment && (
                  <button type="button" onClick={() => openFile(m.messageId)} className="inline-flex items-center gap-1 text-caption font-semibold underline">
                    <Paperclip className="h-3.5 w-3.5" aria-hidden="true" /> {t('consult.openFile')}
                  </button>
                )}
                <p className="text-[11px] opacity-75">{m.mine ? t('consult.you') : s.doctor.fullName} · {localTime(m.sentAt)}</p>
              </div>
            </div>
          ))}
        </Card>
        {problem && <p role="alert" className="text-caption text-danger">{problem}</p>}
        {s.canChat ? (
          <div className="flex items-end gap-2">
            <Button variant="secondary" size="sm" aria-label={t('consult.attach')} onClick={() => fileInput.current?.click()} disabled={busy}>
              <Paperclip className="h-4 w-4" aria-hidden="true" />
            </Button>
            <input
              ref={fileInput}
              type="file"
              hidden
              accept="application/pdf,image/jpeg,image/png"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) send(file)
              }}
            />
            <label className="flex-1">
              <span className="sr-only">{t('consult.message')}</span>
              <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} rows={2} placeholder={t('consult.message')} className="w-full rounded-xl border border-border bg-surface p-3 text-body text-fg" />
            </label>
            <Button onClick={() => send()} disabled={busy || !text.trim()} loading={busy}>
              <Send className="h-4 w-4" aria-hidden="true" /> {t('consult.send')}
            </Button>
          </div>
        ) : (
          <p className="text-caption text-subtle">{t(s.status === 'ENDED' ? 'consult.ended' : s.status === 'CANCELLED' ? 'consult.cancelled' : 'consult.opensAt')}{s.status === 'SCHEDULED' || s.status === 'WAITING' ? ` ${localTime(s.opensAt)}` : ''}</p>
        )}
      </section>
    </div>
  )
}
