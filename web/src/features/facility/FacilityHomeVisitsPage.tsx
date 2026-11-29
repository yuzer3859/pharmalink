import { useState } from 'react';
import { Alert, Button, Card, CardContent, FormControlLabel, Skeleton, Stack, Switch, TextField, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState } from '@/components/common/EmptyState';
import { StatusChip } from '@/components/common/StatusChip';
import { useAuth } from '@/context/AuthContext';
import { useNotify } from '@/context/NotificationContext';
import { usePortal } from '@/hooks/usePortal';
import { offersServices } from '@/services/facilityPortal.service';
import { addressLabel, facilityLabService, labErrorMessage, nextSteps, REASON_STEPS, STEP_LABELS, windowLabel, type HomeVisit } from '@/services/facilityLab.service';
import { facilityErrorMessage, useFacilityProfile } from './useFacility';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Addis_Ababa' }).format(new Date());
const VISITS_KEY = ['facility', 'lab', 'home-visits'] as const;

function VisitCard({ visit, writable }: { visit: HomeVisit; writable: boolean }) {
  const qc = useQueryClient();
  const notify = useNotify();
  const [reasonOpen, setReasonOpen] = useState(false);
  const [reason, setReason] = useState('');
  const step = useMutation({
    mutationFn: (input: { step: string; reason?: string }) => facilityLabService.step(visit.bookingId, input.step, input.reason),
    onSuccess: (_b, input) => {
      qc.invalidateQueries({ queryKey: VISITS_KEY });
      qc.invalidateQueries({ queryKey: ['facility', 'lab', 'bookings'] });
      setReasonOpen(false);
      notify(`${STEP_LABELS[input.step]}: saved.`);
    },
    onError: (e) => {
      qc.invalidateQueries({ queryKey: VISITS_KEY });
      notify(labErrorMessage(e, 'That step could not be saved.'), 'error');
    },
  });
  // Cancelling and rejecting a sample stay on the Lab bookings page.
  const steps = nextSteps({ status: visit.bookingStatus, fulfillmentMode: 'HOME_COLLECTION', homeCollection: { status: visit.status } }).filter((s) => s !== 'cancel' && s !== 'reject-sample');
  const a = visit.address;
  const map = a?.lat != null && a?.lng != null ? `https://www.openstreetmap.org/?mlat=${a.lat}&mlon=${a.lng}#map=17/${a.lat}/${a.lng}` : null;
  return (
    <Card variant="outlined">
      <CardContent>
        <Stack spacing={1}>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
              {windowLabel(visit.windowStart, visit.windowEnd)}
            </Typography>
            <StatusChip status={visit.status.toLowerCase()} />
            <Typography variant="body2" color="text.secondary">
              {visit.bookingNumber}
            </Typography>
          </Stack>
          <Typography variant="body2">
            {a?.recipientName ?? 'Patient'} · {a?.recipientPhone ?? visit.patient.phone ?? '—'}
          </Typography>
          <Typography variant="body2">
            {addressLabel(a)}
            {map ? (
              <>
                {' '}
                ·{' '}
                <a href={map} target="_blank" rel="noopener noreferrer">
                  map
                </a>
              </>
            ) : null}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Tests: {visit.tests.join(', ') || '—'}
          </Typography>
          {visit.notes ? <Typography variant="body2">Note: {visit.notes}</Typography> : null}
          <Typography variant="caption" color="text.secondary">
            Collector: {visit.collector ? (visit.collector.phone ?? visit.collector.email ?? 'assigned') : 'not assigned yet'}
          </Typography>
          {visit.failReason ? <Alert severity="warning">Failed: {visit.failReason}</Alert> : null}
          {writable && steps.length > 0 ? (
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              {steps.map((s) => (
                <Button
                  key={s}
                  size="small"
                  variant={REASON_STEPS.has(s) ? 'outlined' : 'contained'}
                  color={REASON_STEPS.has(s) ? 'error' : 'primary'}
                  disabled={step.isPending}
                  onClick={() => (REASON_STEPS.has(s) ? setReasonOpen(true) : step.mutate({ step: s }))}
                >
                  {STEP_LABELS[s]}
                </Button>
              ))}
            </Stack>
          ) : null}
          {reasonOpen ? (
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
              <TextField size="small" fullWidth autoFocus label="Why the visit failed — the patient sees it" value={reason} onChange={(e) => setReason(e.target.value)} inputProps={{ maxLength: 500 }} />
              <Button variant="contained" color="error" disabled={reason.trim().length < 3 || step.isPending} onClick={() => step.mutate({ step: 'failed', reason })}>
                Confirm
              </Button>
              <Button onClick={() => setReasonOpen(false)}>Back</Button>
            </Stack>
          ) : null}
        </Stack>
      </CardContent>
    </Card>
  );
}

/**
 * Work 175: the day's home sample collections (Work 174) for the lab's collectors: where to go,
 * whom to call, which tests, and the steps — assign, on the way, collected, at the lab, or failed.
 */
export function FacilityHomeVisitsPage() {
  const portal = usePortal();
  const { can } = useAuth();
  const profile = useFacilityProfile();
  const p = profile.data;
  const allowed = offersServices(p?.type);
  const writable = can('facility:manage') && p?.status !== 'SUSPENDED' && allowed;
  const [date, setDate] = useState(today());
  const [mine, setMine] = useState(false);
  const visits = useQuery({ queryKey: [...VISITS_KEY, date, mine], queryFn: () => facilityLabService.homeVisits({ date, mine }), enabled: allowed });

  return (
    <>
      <PageHeader portalName={portal.title} title="Home visits" subtitle="Home sample collections for the day, in visit order. Addis Ababa time." />
      {profile.isLoading ? <Skeleton variant="rounded" height={200} /> : null}
      {profile.error ? <Alert severity="error">{facilityErrorMessage(profile.error, 'Your facility could not be loaded.')}</Alert> : null}
      {p && !allowed ? <Alert severity="info">Only laboratories and diagnostic centres collect samples at home.</Alert> : null}
      {p && allowed ? (
        <>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }} sx={{ mb: 2 }}>
            <TextField size="small" type="date" label="Day" value={date} onChange={(e) => setDate(e.target.value)} InputLabelProps={{ shrink: true }} />
            <FormControlLabel control={<Switch checked={mine} onChange={(e) => setMine(e.target.checked)} />} label="Only my visits" />
          </Stack>
          {visits.isLoading ? <Skeleton variant="rounded" height={160} /> : null}
          {visits.error ? <Alert severity="error">{labErrorMessage(visits.error, 'The visits could not be loaded.')}</Alert> : null}
          {visits.data && visits.data.length === 0 ? <EmptyState title="No home visits this day" description="Open home-collection windows on the Lab times page so patients can book visits." /> : null}
          <Stack spacing={1.5}>
            {(visits.data ?? []).map((v) => (
              <VisitCard key={v.bookingId} visit={v} writable={writable} />
            ))}
          </Stack>
        </>
      ) : null}
    </>
  );
}
