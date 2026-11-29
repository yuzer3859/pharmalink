import { useCallback, useEffect, useState } from 'react'
import { FileText, FolderHeart, RefreshCw, Share2, ShieldCheck, Trash2, Upload } from 'lucide-react'
import { Badge, Button, Card, Segmented, Skeleton } from '../components/ui'
import { PageHero, StaggerItem, StaggerList } from '../components/PageHero'
import { PAGE_PICTURES } from '../catalog/images'
import { localDayLabel, localTime, useDoctors } from '../doctors/doctorsService'
import { consultationError, fileProblem, openLink, RECORD_TYPES, SHARE_DAYS, SHAREABLE, useConsultations } from '../consultations/consultationsService'
import { t, useLanguage } from '../auth/strings'

const FILTERS = ['ALL', ...RECORD_TYPES]
const TYPE_TONES = { APPOINTMENT: 'neutral', CONSULT_NOTE: 'brand', E_PRESCRIPTION: 'success', DIAGNOSTIC_RESULT: 'info', UPLOADED_DOC: 'warning' }

function Timeline({ consultations, language }) {
  const [type, setType] = useState('ALL')
  const [list, setList] = useState({ status: 'loading', items: [] })
  const [adding, setAdding] = useState(false)
  const [file, setFile] = useState(null)
  const [title, setTitle] = useState('')
  const [date, setDate] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(null)

  const load = useCallback(() => {
    setList((l) => ({ ...l, status: 'loading' }))
    consultations
      .timeline(type === 'ALL' ? undefined : type)
      .then((items) => setList({ status: 'ready', items }))
      .catch(() => setList({ status: 'error', items: [] }))
  }, [consultations, type])
  useEffect(load, [load])

  async function add() {
    setBusy(true)
    setProblem(null)
    try {
      await consultations.addDocument({ file, title, occurredOn: date })
      setAdding(false)
      setFile(null)
      setTitle('')
      setDate('')
      load()
    } catch (error) {
      setProblem(consultationError(error))
    } finally {
      setBusy(false)
    }
  }

  async function remove(item) {
    setProblem(null)
    try {
      await consultations.removeDocument(item.recordId)
      load()
    } catch (error) {
      setProblem(consultationError(error))
    }
  }

  async function open(item) {
    setProblem(null)
    try {
      await openLink(() => consultations.fileLink(item.recordId))
    } catch (error) {
      setProblem(consultationError(error))
    }
  }

  const missing = adding ? fileProblem(file) ?? (title.trim().length < 2 ? 'records.problem.title' : null) : null
  return (
    <section className="space-y-3" aria-labelledby="timeline">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="timeline" className="font-display text-h3 text-fg">{t('records.timeline')}</h2>
        <Button variant="secondary" size="sm" onClick={() => setAdding((a) => !a)}>
          <Upload className="h-4 w-4" aria-hidden="true" /> {t('records.addDocument')}
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button key={f} type="button" aria-pressed={type === f} onClick={() => setType(f)} className={`rounded-full px-3 py-1 text-caption font-semibold ${type === f ? 'bg-brand-500 text-white' : 'bg-surface-2 text-fg'}`}>
            {t(`records.type.${f}`)}
          </button>
        ))}
      </div>
      {adding && (
        <Card className="space-y-2 p-4">
          <label className="block text-caption text-muted">
            {t('records.file')}
            <input type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="mt-1 block w-full text-caption" />
          </label>
          <label className="block text-caption text-muted">
            {t('records.docTitle')}
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} className="mt-1 w-full rounded-xl border border-border bg-surface p-2.5 text-body text-fg" />
          </label>
          <label className="block text-caption text-muted">
            {t('records.date')}
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="mt-1 w-full rounded-xl border border-border bg-surface p-2.5 text-body text-fg" />
          </label>
          {missing && <p className="text-caption text-subtle">{t(missing)}</p>}
          <Button size="sm" onClick={add} disabled={!!missing || busy} loading={busy}>{t('records.save')}</Button>
        </Card>
      )}
      {problem && <p role="alert" className="text-caption text-danger">{problem}</p>}
      {list.status === 'loading' && <Skeleton className="h-40" />}
      {list.status === 'error' && (
        <Card className="flex flex-col items-center gap-3 p-8 text-center">
          <p className="text-body text-fg">{t('search.unavailable')}</p>
          <Button variant="secondary" size="sm" onClick={load}><RefreshCw className="h-4 w-4" aria-hidden="true" /> {t('common.tryAgain')}</Button>
        </Card>
      )}
      {list.status === 'ready' && list.items.length === 0 && <Card className="p-8 text-center text-body text-fg">{t('records.empty')}</Card>}
      <StaggerList className="space-y-2">
        {list.items.map((item) => (
          <StaggerItem key={item.recordId}>
            <Card className="space-y-1 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={TYPE_TONES[item.type] ?? 'neutral'}>{t(`records.type.${item.type}`)}</Badge>
                {item.occurredAt && <span className="text-caption text-muted">{localDayLabel(item.occurredAt, language)}</span>}
              </div>
              <p className="text-body font-semibold text-fg">{item.title}</p>
              {item.summary && <p className="text-caption text-muted">{item.summary}</p>}
              {item.type === 'CONSULT_NOTE' && item.details?.advice && <p className="text-caption text-muted">{t('consult.advice')}: {item.details.advice}</p>}
              {(item.hasFile || item.type === 'UPLOADED_DOC') && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {item.hasFile && <Button variant="secondary" size="sm" onClick={() => open(item)}><FileText className="h-4 w-4" aria-hidden="true" /> {t('records.open')}</Button>}
                  {item.type === 'UPLOADED_DOC' && <Button variant="ghost" size="sm" onClick={() => remove(item)}><Trash2 className="h-4 w-4" aria-hidden="true" /> {t('records.remove')}</Button>}
                </div>
              )}
            </Card>
          </StaggerItem>
        ))}
      </StaggerList>
    </section>
  )
}

function Sharing({ consultations, language }) {
  const doctors = useDoctors()
  const [consents, setConsents] = useState({ status: 'loading', items: [] })
  const [log, setLog] = useState([])
  const [q, setQ] = useState('')
  const [hits, setHits] = useState([])
  const [doctor, setDoctor] = useState(null)
  const [types, setTypes] = useState(['CONSULT_NOTE', 'DIAGNOSTIC_RESULT'])
  const [days, setDays] = useState(7)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(null)
  const [notice, setNotice] = useState(null)

  const load = useCallback(() => {
    consultations.consents().then((items) => setConsents({ status: 'ready', items })).catch(() => setConsents({ status: 'error', items: [] }))
    consultations.accessLog().then(setLog).catch(() => setLog([]))
  }, [consultations])
  useEffect(load, [load])

  useEffect(() => {
    if (q.trim().length < 2) return setHits([])
    const controller = new AbortController()
    const id = setTimeout(() => {
      doctors.search({ q }, { signal: controller.signal }).then((r) => setHits(r.items.slice(0, 5))).catch(() => setHits([]))
    }, 250)
    return () => {
      clearTimeout(id)
      controller.abort()
    }
  }, [doctors, q])

  async function share() {
    setBusy(true)
    setProblem(null)
    try {
      await consultations.share({ doctorId: doctor.doctorId, recordTypes: types, days })
      setNotice('shared')
      setDoctor(null)
      setQ('')
      load()
    } catch (error) {
      setProblem(consultationError(error))
    } finally {
      setBusy(false)
    }
  }

  async function revoke(consentId) {
    setProblem(null)
    try {
      await consultations.revoke(consentId)
      setNotice('revoked')
      load()
    } catch (error) {
      setProblem(consultationError(error))
    }
  }

  const active = consents.items.filter((c) => c.status === 'ACTIVE')
  return (
    <section className="space-y-3" aria-labelledby="sharing">
      <h2 id="sharing" className="flex items-center gap-2 font-display text-h3 text-fg"><Share2 className="h-5 w-5 text-brand-600" aria-hidden="true" /> {t('records.sharing')}</h2>
      <p className="text-caption text-muted">{t('records.sharingHint')}</p>
      {notice && <p role="status" className="rounded-2xl bg-success/12 px-4 py-3 text-body text-success">{t(`records.notice.${notice}`)}</p>}
      {problem && <p role="alert" className="text-caption text-danger">{problem}</p>}
      {active.map((c) => (
        <Card key={c.consentId} className="flex flex-wrap items-center gap-3 p-4">
          <div className="min-w-0 flex-1">
            <p className="text-body font-semibold text-fg">{c.doctor.fullName}</p>
            <p className="text-caption text-muted">{c.recordTypes.map((x) => t(`records.type.${x}`)).join(', ')} · {t('records.until', { date: localDayLabel(c.validUntil, language) })}</p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => revoke(c.consentId)}>{t('records.stopSharing')}</Button>
        </Card>
      ))}
      <Card className="space-y-3 p-4">
        <p className="text-body font-semibold text-fg">{t('records.shareWith')}</p>
        {doctor ? (
          <div className="flex items-center gap-2">
            <Badge tone="brand">{doctor.fullName}</Badge>
            <Button variant="ghost" size="sm" onClick={() => setDoctor(null)}>{t('records.change')}</Button>
          </div>
        ) : (
          <div className="space-y-1">
            <label className="block text-caption text-muted">
              {t('records.findDoctor')}
              <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={120} className="mt-1 w-full rounded-xl border border-border bg-surface p-2.5 text-body text-fg" />
            </label>
            {hits.map((d) => (
              <button key={d.doctorId} type="button" onClick={() => setDoctor(d)} className="block w-full rounded-xl px-3 py-2 text-left text-caption hover:bg-surface-2">
                <span className="font-semibold text-fg">{d.fullName}</span> <span className="text-muted">{d.specialty ?? ''}</span>
              </button>
            ))}
          </div>
        )}
        <fieldset className="flex flex-wrap gap-3">
          <legend className="mb-1 text-caption text-muted">{t('records.whatToShare')}</legend>
          {SHAREABLE.map((x) => (
            <label key={x} className="flex items-center gap-1.5 text-caption text-fg">
              <input type="checkbox" checked={types.includes(x)} onChange={(e) => setTypes((ts) => (e.target.checked ? [...ts, x] : ts.filter((y) => y !== x)))} />
              {t(`records.type.${x}`)}
            </label>
          ))}
        </fieldset>
        <Segmented options={SHARE_DAYS.map((d) => ({ value: d, label: t('records.days', { days: d }) }))} value={days} onChange={setDays} />
        <Button size="sm" onClick={share} disabled={!doctor || types.length === 0 || busy} loading={busy}><ShieldCheck className="h-4 w-4" aria-hidden="true" /> {t('records.share')}</Button>
      </Card>
      {log.length > 0 && (
        <Card className="space-y-1 p-4">
          <p className="text-body font-semibold text-fg">{t('records.whoLooked')}</p>
          {log.slice(0, 20).map((l, i) => (
            <p key={i} className="text-caption text-muted">
              {localDayLabel(l.at, language)}, {localTime(l.at)} · {l.doctorName || t('records.aDoctor')} · {t(`records.access.${l.accessType}`)}{l.outcome === 'DENY' ? ` · ${t('records.refused')}` : ''}
            </p>
          ))}
        </Card>
      )}
    </section>
  )
}

function DataRights({ consultations, language }) {
  const [items, setItems] = useState([])
  const [problem, setProblem] = useState(null)
  const load = useCallback(() => consultations.dataRequests().then(setItems).catch(() => setItems([])), [consultations])
  useEffect(() => {
    load()
  }, [load])
  async function ask(type) {
    setProblem(null)
    try {
      await consultations.requestData(type)
      load()
    } catch (error) {
      setProblem(consultationError(error))
    }
  }
  return (
    <section className="space-y-2" aria-labelledby="rights">
      <h2 id="rights" className="font-display text-h3 text-fg">{t('records.yourData')}</h2>
      <p className="text-caption text-muted">{t('records.yourDataHint')}</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={() => ask('EXPORT')}>{t('records.askExport')}</Button>
        <Button variant="ghost" size="sm" onClick={() => ask('DELETE')}>{t('records.askDelete')}</Button>
      </div>
      {problem && <p role="alert" className="text-caption text-danger">{problem}</p>}
      {items.map((r) => (
        <p key={r.requestId} className="text-caption text-muted">
          {t(`records.request.${r.type}`)} · {localDayLabel(r.createdAt, language)} · {t(`records.requestStatus.${r.status}`)}
        </p>
      ))}
    </section>
  )
}

/**
 * Work 181: the customer's health records (Work 179) — one timeline of appointments,
 * consultation summaries, e-prescriptions, lab results and their own documents; sharing chosen
 * records with a doctor for a while (and who looked); export and deletion requests.
 */
export default function HealthRecords() {
  const consultations = useConsultations()
  const language = useLanguage()
  const [tab, setTab] = useState('timeline')
  return (
    <div className="space-y-6">
      <PageHero icon={FolderHeart} title={t('records.title')} subtitle={t('records.subtitle')} pictures={PAGE_PICTURES.doctors} />
      <Segmented options={[{ value: 'timeline', label: t('records.timeline') }, { value: 'sharing', label: t('records.sharing') }, { value: 'rights', label: t('records.yourData') }]} value={tab} onChange={setTab} />
      {tab === 'timeline' && <Timeline consultations={consultations} language={language} />}
      {tab === 'sharing' && <Sharing consultations={consultations} language={language} />}
      {tab === 'rights' && <DataRights consultations={consultations} language={language} />}
    </div>
  )
}
