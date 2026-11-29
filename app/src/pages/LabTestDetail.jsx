import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, FileText, FlaskConical, Home as HomeIcon, MapPin } from 'lucide-react'
import { Badge, Button, Card, Skeleton } from '../components/ui'
import { PageHero } from '../components/PageHero'
import { PAGE_PICTURES } from '../catalog/images'
import { localDayLabel, localTime } from '../doctors/doctorsService'
import { LAB_TONES, labError, useLabBookings } from '../labs/labsService'
import { t, useLanguage } from '../auth/strings'

const FLAG_TONES = { NORMAL: 'success', HIGH: 'warning', LOW: 'warning', CRITICAL: 'danger' }
const HOME_STEPS = ['SCHEDULED', 'COLLECTOR_ASSIGNED', 'EN_ROUTE', 'COLLECTED', 'DROPPED_AT_LAB']

/**
 * Work 176: one lab booking — where and when, the home visit's progress, and each test's current
 * result: values with their unit, reference range and flag, and the lab's file, opened through a
 * short-lived link the server logs. A corrected result says so.
 */
export default function LabTestDetail() {
  const { id } = useParams()
  const labs = useLabBookings()
  const language = useLanguage()
  const [booking, setBooking] = useState({ status: 'loading', data: null })
  const [results, setResults] = useState({ status: 'loading', data: null })
  const [opening, setOpening] = useState(null)
  const [problem, setProblem] = useState(null)

  useEffect(() => {
    let live = true
    labs
      .booking(id)
      .then((data) => live && setBooking({ status: 'ready', data }))
      .catch((error) => live && setBooking({ status: error?.status === 404 ? 'missing' : 'error', data: null }))
    labs
      .results(id)
      .then((data) => live && setResults({ status: 'ready', data }))
      .catch(() => live && setResults({ status: 'error', data: null }))
    return () => {
      live = false
    }
  }, [labs, id])

  async function openFile(resultId) {
    setOpening(resultId)
    setProblem(null)
    // Open the tab now, while the tap still counts as the customer's, then point it at the link.
    const tab = window.open('', '_blank')
    try {
      const link = await labs.resultLink(id, resultId)
      if (tab) {
        tab.opener = null
        tab.location.href = link.url
      } else {
        window.location.assign(link.url)
      }
    } catch (error) {
      tab?.close()
      setProblem(labError(error))
    } finally {
      setOpening(null)
    }
  }

  const back = (
    <Link to="/lab-tests" className="inline-flex items-center gap-1 text-caption font-semibold text-brand-600">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" /> {t('labs.backToMine')}
    </Link>
  )
  if (booking.status === 'loading') return <div className="space-y-4">{back}<Skeleton className="h-40" /><Skeleton className="h-48" /></div>
  if (booking.status !== 'ready') {
    return (
      <div className="space-y-4">
        {back}
        <Card className="p-8 text-center text-body text-fg">{t(booking.status === 'missing' ? 'labs.missing' : 'search.unavailable')}</Card>
      </div>
    )
  }

  const b = booking.data
  const home = b.homeCollection
  const step = home ? HOME_STEPS.indexOf(home.status) : -1
  const items = results.data?.items ?? []
  return (
    <div className="space-y-6">
      {back}
      <PageHero icon={FlaskConical} title={b.provider?.name ?? t('labs.mineTitle')} subtitle={b.bookingNumber} pictures={PAGE_PICTURES.diagnostics}>
        <Badge tone={LAB_TONES[b.status] ?? 'neutral'}>{t(`labs.status.${b.status}`)}</Badge>
      </PageHero>

      <Card className="space-y-2 p-5">
        {b.scheduledAt && (
          <p className="text-body font-semibold text-fg">
            {localDayLabel(b.scheduledAt, language)}, {localTime(b.scheduledAt)}
            {home ? `–${localTime(home.windowEnd)}` : ''}
          </p>
        )}
        <p className="flex items-center gap-1 text-caption text-muted">
          {home ? <HomeIcon className="h-3.5 w-3.5" aria-hidden="true" /> : <MapPin className="h-3.5 w-3.5" aria-hidden="true" />}
          {home ? [b.homeAddress?.addressLine, b.homeAddress?.subcity, b.homeAddress?.city].filter(Boolean).join(', ') || t('labs.atHome') : [b.location?.name, b.location?.city].filter(Boolean).join(', ')}
        </p>
        {home && home.status !== 'FAILED' && (
          <ol className="flex flex-wrap gap-2 pt-1" aria-label={t('labs.visitProgress')}>
            {HOME_STEPS.map((s, i) => (
              <li key={s} aria-current={i === step ? 'step' : undefined}>
                <Badge tone={i <= step ? 'brand' : 'neutral'}>{t(`labs.visit.${s}`)}</Badge>
              </li>
            ))}
          </ol>
        )}
        {home?.failReason && <p className="text-caption text-danger">{t('labs.reason', { reason: home.failReason })}</p>}
        {b.cancelReason && <p className="text-caption text-subtle">{t('labs.reason', { reason: b.cancelReason })}</p>}
      </Card>

      <section className="space-y-3" aria-labelledby="results">
        <h2 id="results" className="font-display text-h3 text-fg">{t('labs.results')}</h2>
        {problem && <p role="alert" className="text-caption text-danger">{problem}</p>}
        {results.status === 'loading' && <Skeleton className="h-32" />}
        {results.status === 'error' && <Card className="p-6 text-center text-body text-fg">{t('search.unavailable')}</Card>}
        {items.map((item) => (
          <Card key={item.itemId} className="space-y-2 p-5">
            <div className="flex flex-wrap items-center gap-2">
              <p className="flex-1 text-body font-semibold text-fg">{item.name}</p>
              {item.result?.corrected && <Badge tone="info">{t('labs.corrected')}</Badge>}
            </div>
            {!item.result && <p className="text-caption text-muted">{t('labs.notYet')}</p>}
            {item.result && item.result.analytes.length > 0 && (
              <table className="w-full text-left text-caption">
                <thead className="text-subtle">
                  <tr>
                    <th className="py-1 font-semibold">{t('labs.value')}</th>
                    <th className="py-1 font-semibold">{t('labs.result')}</th>
                    <th className="py-1 font-semibold">{t('labs.range')}</th>
                  </tr>
                </thead>
                <tbody>
                  {item.result.analytes.map((a, i) => (
                    <tr key={`${a.name}-${i}`} className="border-t border-border">
                      <td className="py-1.5 text-fg">{a.name}</td>
                      <td className="py-1.5 font-semibold text-fg">
                        {[a.value, a.unit].filter(Boolean).join(' ') || '—'}
                        {a.flag && <Badge tone={FLAG_TONES[a.flag] ?? 'neutral'} className="ml-2">{t(`labs.flag.${a.flag}`)}</Badge>}
                      </td>
                      <td className="py-1.5 text-muted">{a.referenceRange ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {item.result?.hasFile && (
              <Button variant="secondary" size="sm" onClick={() => openFile(item.result.resultId)} disabled={opening !== null} loading={opening === item.result.resultId}>
                <FileText className="h-4 w-4" aria-hidden="true" /> {t('labs.openFile')}
              </Button>
            )}
          </Card>
        ))}
        {items.some((i) => i.result) && <p className="text-caption text-subtle">{t('labs.resultsNote')}</p>}
      </section>
    </div>
  )
}
