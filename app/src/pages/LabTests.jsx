import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { FlaskConical, Home as HomeIcon, MapPin, RefreshCw } from 'lucide-react'
import { Badge, Button, Card, Segmented, Skeleton } from '../components/ui'
import { PageHero, StaggerItem, StaggerList } from '../components/PageHero'
import { PAGE_PICTURES } from '../catalog/images'
import { formatMinorUnits } from '../lib/utils'
import { localDayLabel, localTime } from '../doctors/doctorsService'
import { LAB_TONES, labError, useLabBookings } from '../labs/labsService'
import { t, useLanguage } from '../auth/strings'

/**
 * Work 176: the customer's lab bookings (Works 172–174) — upcoming and past — with the home
 * visit's progress, Cancel (up to 2 hours before, and before a collector sets off), and a link to
 * the results.
 */
export default function LabTests() {
  const labs = useLabBookings()
  const language = useLanguage()
  const { state } = useLocation()
  const [scope, setScope] = useState('upcoming')
  const [list, setList] = useState({ status: 'loading', items: [] })
  const [cancelling, setCancelling] = useState(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(null)
  const [notice, setNotice] = useState(state?.notice ?? null)

  const load = useCallback(() => {
    setList((l) => ({ ...l, status: 'loading' }))
    labs
      .mine(scope)
      .then((items) => setList({ status: 'ready', items }))
      .catch(() => setList({ status: 'error', items: [] }))
  }, [labs, scope])
  useEffect(load, [load])

  async function cancel() {
    setBusy(true)
    setProblem(null)
    try {
      await labs.cancel(cancelling.bookingId, reason)
      setCancelling(null)
      setReason('')
      setNotice('cancelled')
      load()
    } catch (error) {
      setProblem(labError(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHero icon={FlaskConical} title={t('labs.mineTitle')} subtitle={t('labs.mineSubtitle')} pictures={PAGE_PICTURES.diagnostics} />
      {notice && <p role="status" className="rounded-2xl bg-success/12 px-4 py-3 text-body text-success">{t(`labs.notice.${notice}`)}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented options={[{ value: 'upcoming', label: t('appointments.upcoming') }, { value: 'past', label: t('appointments.past') }]} value={scope} onChange={setScope} />
        <Button as={Link} to="/diagnostics" variant="secondary" size="sm">{t('labs.bookAnother')}</Button>
      </div>

      {list.status === 'loading' && <div className="space-y-3">{[0, 1].map((i) => <Skeleton key={i} className="h-28" />)}</div>}
      {list.status === 'error' && (
        <Card className="flex flex-col items-center gap-3 p-8 text-center">
          <p className="text-body text-fg">{t('search.unavailable')}</p>
          <Button variant="secondary" size="sm" onClick={load}><RefreshCw className="h-4 w-4" aria-hidden="true" /> {t('common.tryAgain')}</Button>
        </Card>
      )}
      {list.status === 'ready' && list.items.length === 0 && <Card className="p-8 text-center text-body text-fg">{t(scope === 'upcoming' ? 'labs.noneUpcoming' : 'labs.nonePast')}</Card>}
      <StaggerList className="space-y-3">
        {list.items.map((b) => (
          <StaggerItem key={b.bookingId}>
            <Card className="space-y-2 p-5">
              <div className="flex flex-wrap items-center gap-2">
                {b.scheduledAt && <p className="text-body-lg font-semibold text-fg">{localDayLabel(b.scheduledAt, language)}, {localTime(b.scheduledAt)}{b.homeCollection ? `–${localTime(b.homeCollection.windowEnd)}` : ''}</p>}
                <Badge tone={LAB_TONES[b.status] ?? 'neutral'}>{t(`labs.status.${b.status}`)}</Badge>
              </div>
              <p className="text-body text-fg">
                <Link to={`/care/${b.provider?.providerId}`} className="font-semibold text-brand-600">{b.provider?.name}</Link> · {b.items.map((i) => i.name).join(', ')}
              </p>
              <p className="flex items-center gap-1 text-caption text-muted">
                {b.homeCollection ? <HomeIcon className="h-3.5 w-3.5" aria-hidden="true" /> : <MapPin className="h-3.5 w-3.5" aria-hidden="true" />}
                {b.homeCollection ? `${t('labs.atHome')} · ${t(`labs.visit.${b.homeCollection.status}`)}` : [b.location?.name, b.location?.city].filter(Boolean).join(', ')}
              </p>
              <p className="text-caption text-muted">
                {b.bookingNumber} · {t(b.payAt === 'COLLECTOR' ? 'labs.toPayCollector' : 'labs.toPayCentre', { total: formatMinorUnits(b.totalPrice, b.currency) })}
              </p>
              {b.cancelReason && <p className="text-caption text-subtle">{t('labs.reason', { reason: b.cancelReason })}</p>}
              {b.homeCollection?.failReason && <p className="text-caption text-subtle">{t('labs.reason', { reason: b.homeCollection.failReason })}</p>}
              <div className="flex flex-wrap gap-2 pt-1">
                <Button as={Link} to={`/lab-tests/${b.bookingId}`} variant={b.status === 'RESULT_READY' ? 'primary' : 'secondary'} size="sm">
                  {t(b.status === 'RESULT_READY' ? 'labs.viewResults' : 'labs.details')}
                </Button>
                {b.canCancel && <Button variant="ghost" size="sm" onClick={() => { setCancelling(b); setProblem(null) }}>{t('appointments.cancel')}</Button>}
              </div>
              {cancelling?.bookingId === b.bookingId && (
                <div className="space-y-2 rounded-2xl bg-surface-2 p-4">
                  <p className="text-body text-fg">{t('labs.confirmCancel')}</p>
                  <label className="block text-caption text-muted">
                    {t('appointments.cancelReason')}
                    <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={2} className="mt-1 w-full rounded-xl border border-border bg-surface p-3 text-body text-fg" />
                  </label>
                  {problem && <p role="alert" className="text-caption text-danger">{problem}</p>}
                  <div className="flex gap-2">
                    <Button variant="danger" size="sm" onClick={cancel} disabled={busy} loading={busy}>{t('appointments.cancelYes')}</Button>
                    <Button variant="ghost" size="sm" onClick={() => setCancelling(null)} disabled={busy}>{t('appointments.keep')}</Button>
                  </div>
                </div>
              )}
            </Card>
          </StaggerItem>
        ))}
      </StaggerList>
    </div>
  )
}
