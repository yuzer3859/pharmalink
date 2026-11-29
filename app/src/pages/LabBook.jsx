import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, FlaskConical, Home as HomeIcon, MapPin } from 'lucide-react'
import { Badge, Button, Card, Segmented, Skeleton } from '../components/ui'
import { PageHero } from '../components/PageHero'
import { PAGE_PICTURES } from '../catalog/images'
import { formatMinorUnits } from '../lib/utils'
import { useAuth } from '../auth/AuthContext'
import { useCare } from '../care/careService'
import { localDayLabel, localTime, slotsByDay } from '../doctors/doctorsService'
import { bookingProblem, HOME_COLLECTABLE, LAB_TYPES, labError, MAX_TESTS, useLabBookings } from '../labs/labsService'
import { t, useLanguage } from '../auth/strings'

/**
 * Work 176: booking lab tests (Works 172 and 174). The customer picks one or more of the lab's
 * tests, at the centre or — for tests a collector can take — at home with a saved address, then a
 * time; tests with preparation need it read and confirmed. Confirmed at once; paid at the centre
 * or to the collector.
 */
export default function LabBook() {
  const { id } = useParams()
  const care = useCare()
  const labs = useLabBookings()
  const { status } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const language = useLanguage()
  const [provider, setProvider] = useState({ status: 'loading', data: null })
  const [chosen, setChosen] = useState([])
  const [mode, setMode] = useState('AT_CENTER')
  const [slots, setSlots] = useState({ status: 'loading', items: [] })
  const [picked, setPicked] = useState(null)
  const [addresses, setAddresses] = useState({ status: 'idle', items: [] })
  const [addressId, setAddressId] = useState('')
  const [prepAcknowledged, setPrepAcknowledged] = useState(false)
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    care
      .provider(id, { signal: controller.signal })
      .then((data) => setProvider({ status: 'ready', data }))
      .catch((error) => error?.code !== 'ABORTED' && setProvider({ status: error?.status === 404 ? 'missing' : 'error', data: null }))
    return () => controller.abort()
  }, [care, id])

  useEffect(() => {
    const controller = new AbortController()
    setSlots({ status: 'loading', items: [] })
    setPicked(null)
    care
      .labSlots(id, { mode }, { signal: controller.signal })
      .then((items) => setSlots({ status: 'ready', items }))
      .catch((error) => error?.code !== 'ABORTED' && setSlots({ status: 'error', items: [] }))
    return () => controller.abort()
  }, [care, id, mode])

  useEffect(() => {
    if (mode !== 'HOME_COLLECTION' || status !== 'signedIn' || addresses.status !== 'idle') return
    setAddresses({ status: 'loading', items: [] })
    labs
      .addresses()
      .then((items) => {
        setAddresses({ status: 'ready', items })
        const preferred = items.find((a) => a.isDefault) ?? items[0]
        if (preferred) setAddressId(preferred.id)
      })
      .catch(() => setAddresses({ status: 'error', items: [] }))
  }, [mode, status, labs, addresses.status])

  const p = provider.data
  const services = useMemo(() => (p?.services ?? []).filter((s) => s.isAvailable !== false), [p])
  const selected = services.filter((s) => chosen.includes(s.serviceId))
  const homePossible = selected.length === 0 ? services.some((s) => HOME_COLLECTABLE.includes(s.type)) : selected.every((s) => HOME_COLLECTABLE.includes(s.type))
  const prep = selected.filter((s) => s.preparationInstructions?.trim())
  const total = selected.reduce((sum, s) => sum + (s.price ?? 0), 0)
  const days = slotsByDay(slots.items)

  useEffect(() => {
    if (mode === 'HOME_COLLECTION' && !homePossible) setMode('AT_CENTER')
  }, [mode, homePossible])

  const toggle = (serviceId) => setChosen((list) => (list.includes(serviceId) ? list.filter((x) => x !== serviceId) : list.length < MAX_TESTS ? [...list, serviceId] : list))
  const missing = bookingProblem({ serviceIds: chosen, slotId: picked?.slotId, mode, addressId, needsPrep: prep.length > 0, prepAcknowledged })

  async function confirm() {
    setSaving(true)
    setProblem(null)
    try {
      await labs.book({ providerId: id, serviceIds: chosen, slotId: picked.slotId, mode, addressId, prepAcknowledged: prep.length > 0 ? prepAcknowledged : undefined, notes })
      navigate('/lab-tests', { state: { notice: 'booked' } })
    } catch (error) {
      setProblem(labError(error))
      if (error?.code === 'SLOT_UNAVAILABLE') {
        setPicked(null)
        care.labSlots(id, { mode }).then((items) => setSlots({ status: 'ready', items })).catch(() => {})
      }
    } finally {
      setSaving(false)
    }
  }

  const back = (
    <Link to={`/care/${id}`} className="inline-flex items-center gap-1 text-caption font-semibold text-brand-600">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" /> {t('labs.backToLab')}
    </Link>
  )
  if (provider.status === 'loading') return <div className="space-y-4">{back}<Skeleton className="h-40" /><Skeleton className="h-48" /></div>
  if (provider.status !== 'ready' || !LAB_TYPES.includes(p.type)) {
    return (
      <div className="space-y-4">
        {back}
        <Card className="p-8 text-center text-body text-fg">{t(provider.status === 'error' ? 'search.unavailable' : 'care.missing')}</Card>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {back}
      <PageHero icon={FlaskConical} title={t('labs.bookTitle', { name: p.displayName })} subtitle={t('labs.bookSubtitle')} pictures={PAGE_PICTURES.diagnostics} />

      <section className="space-y-3" aria-labelledby="tests">
        <h2 id="tests" className="font-display text-h3 text-fg">{t('labs.chooseTests')}</h2>
        {services.length === 0 && <Card className="p-6 text-center text-body text-fg">{t('labs.noTests')}</Card>}
        <div className="space-y-2">
          {services.map((s) => (
            <label key={s.serviceId} className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-4 ${chosen.includes(s.serviceId) ? 'border-brand-500 bg-brand-500/5' : 'border-border bg-surface'}`}>
              <input type="checkbox" checked={chosen.includes(s.serviceId)} onChange={() => toggle(s.serviceId)} className="mt-1 h-4 w-4" />
              <span className="min-w-0 flex-1">
                <span className="block text-body font-semibold text-fg">{s.name}</span>
                {s.preparationInstructions && <span className="block text-caption text-muted">{s.preparationInstructions}</span>}
                {!HOME_COLLECTABLE.includes(s.type) && <span className="block text-caption text-subtle">{t('labs.centreOnly')}</span>}
              </span>
              <span className="shrink-0 text-body font-semibold text-fg">{s.price === null ? t('care.priceOnRequest') : formatMinorUnits(s.price, s.currency)}</span>
            </label>
          ))}
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="where">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="where" className="font-display text-h3 text-fg">{t('labs.pickTime')}</h2>
          {homePossible && (
            <Segmented
              options={[{ value: 'AT_CENTER', label: t('labs.atCentre') }, { value: 'HOME_COLLECTION', label: t('labs.atHome') }]}
              value={mode}
              onChange={setMode}
            />
          )}
        </div>
        {mode === 'HOME_COLLECTION' && <p className="text-caption text-muted">{t('labs.homeHint')}</p>}
        {slots.status === 'loading' && <Skeleton className="h-32" />}
        {slots.status === 'error' && <Card className="p-6 text-center text-body text-fg">{t('search.unavailable')}</Card>}
        {slots.status === 'ready' && days.length === 0 && <Card className="p-6 text-center text-body text-fg">{t(mode === 'HOME_COLLECTION' ? 'labs.noHomeTimes' : 'labs.noTimes')}</Card>}
        <div className="space-y-3">
          {days.map(({ date, items }) => (
            <div key={date}>
              <p className="mb-1.5 text-caption font-semibold text-fg">{localDayLabel(items[0].startAt, language)}</p>
              <div className="flex flex-wrap gap-2">
                {items.map((s) => (
                  <button
                    key={s.slotId}
                    type="button"
                    aria-pressed={picked?.slotId === s.slotId}
                    onClick={() => setPicked(s)}
                    className={`rounded-xl border px-3 py-2 text-caption font-semibold transition ${picked?.slotId === s.slotId ? 'border-brand-500 bg-brand-500 text-white' : 'border-border bg-surface text-fg hover:border-brand-400'}`}
                  >
                    {mode === 'HOME_COLLECTION' ? `${localTime(s.startAt)}–${localTime(s.endAt)}` : localTime(s.startAt)}
                    {s.location?.name ? <span className="block text-[11px] font-normal opacity-80">{s.location.name}</span> : null}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      {picked && (
        <Card className="space-y-3 p-5">
          <p className="text-body font-semibold text-fg">
            {t('doctors.confirmWhen', { when: `${localDayLabel(picked.startAt, language)}, ${localTime(picked.startAt)}` })}
            {mode === 'HOME_COLLECTION' ? ` · ${t('labs.atHome')}` : picked.location?.name ? ` · ${picked.location.name}` : ''}
          </p>
          {selected.length > 0 && (
            <p className="text-caption text-muted">
              {selected.map((s) => s.name).join(', ')} · {t('labs.total', { total: formatMinorUnits(total, selected[0]?.currency ?? 'ETB') })}
            </p>
          )}
          {status === 'signedIn' ? (
            <>
              {mode === 'HOME_COLLECTION' && (
                <div className="space-y-2">
                  <p className="flex items-center gap-1 text-caption font-semibold text-fg"><HomeIcon className="h-3.5 w-3.5" aria-hidden="true" /> {t('labs.collectAt')}</p>
                  {addresses.status === 'loading' && <Skeleton className="h-12" />}
                  {addresses.status === 'error' && <p className="text-caption text-danger">{t('search.unavailable')}</p>}
                  {addresses.status === 'ready' && addresses.items.length === 0 && (
                    <p className="text-caption text-muted">
                      {t('labs.noAddress')} <Link to="/account" className="font-semibold text-brand-600">{t('labs.addAddress')}</Link>
                    </p>
                  )}
                  {addresses.items.map((a) => (
                    <label key={a.id} className="flex cursor-pointer items-start gap-2 rounded-xl border border-border p-3 text-caption text-fg">
                      <input type="radio" name="address" checked={addressId === a.id} onChange={() => setAddressId(a.id)} className="mt-0.5" />
                      <span>
                        <MapPin className="mr-1 inline h-3.5 w-3.5 text-subtle" aria-hidden="true" />
                        {[a.addressLine, a.subcity, a.city].filter(Boolean).join(', ') || a.recipientName}
                        {(a.lat === null || a.lat === undefined) && <Badge tone="warning" className="ml-2">{t('labs.noMap')}</Badge>}
                      </span>
                    </label>
                  ))}
                </div>
              )}
              {prep.length > 0 && (
                <label className="flex items-start gap-2 rounded-xl bg-warning/10 p-3 text-caption text-fg">
                  <input type="checkbox" checked={prepAcknowledged} onChange={(e) => setPrepAcknowledged(e.target.checked)} className="mt-0.5" />
                  <span>{t('labs.prepConfirm', { tests: prep.map((s) => s.name).join(', ') })}</span>
                </label>
              )}
              <label className="block text-caption text-muted">
                {t('labs.notes')}
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} rows={2} className="mt-1 w-full rounded-xl border border-border bg-surface p-3 text-body text-fg" />
              </label>
              {missing && <p className="text-caption text-subtle">{t(missing)}</p>}
              {problem && <p role="alert" className="text-caption text-danger">{problem}</p>}
              <Button onClick={confirm} disabled={!!missing || saving} loading={saving}>
                <FlaskConical className="h-4 w-4" aria-hidden="true" /> {t('labs.book')}
              </Button>
              <p className="text-caption text-subtle">{t(mode === 'HOME_COLLECTION' ? 'labs.payCollector' : 'labs.payCentre')}</p>
            </>
          ) : (
            <Button as={Link} to="/login" state={{ from: location.pathname + location.search }}>
              {t('doctors.signInToBook')}
            </Button>
          )}
        </Card>
      )}
    </div>
  )
}
