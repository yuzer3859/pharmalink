import { useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Chip, Grid, Skeleton, Stack, Typography } from '@mui/material';
import { useMutation, useQuery } from '@tanstack/react-query';
import { PageHeader } from '@/components/common/PageHeader';
import { useNotify } from '@/context/NotificationContext';
import { usePortal } from '@/hooks/usePortal';
import { localDay } from '@/services/doctorPortal.service';
import { consultationErrorMessage, consultationsService, RECORD_TYPE_LABELS, type SharedPatient, type TimelineItem } from '@/services/consultations.service';

function Timeline({ patient }: { patient: SharedPatient }) {
  const notify = useNotify();
  const timeline = useQuery({ queryKey: ['doctor', 'records', patient.patient.userId], queryFn: () => consultationsService.patientTimeline(patient.patient.userId) });
  const open = useMutation({
    mutationFn: (item: TimelineItem) => consultationsService.patientFileLink(patient.patient.userId, item.recordId),
    onSuccess: (link) => window.open(link.url, '_blank', 'noopener'),
    onError: (e) => notify(consultationErrorMessage(e, 'The file could not be opened.'), 'error'),
  });
  if (timeline.isLoading) return <Skeleton variant="rounded" height={240} />;
  if (timeline.error) return <Alert severity="error">{consultationErrorMessage(timeline.error, 'The records could not be loaded.')}</Alert>;
  const items = timeline.data?.items ?? [];
  return (
    <Stack spacing={1.5}>
      <Alert severity="info">Shared until {localDay(timeline.data!.validUntil)}. The patient sees each time you open their records.</Alert>
      {items.length === 0 ? <Typography color="text.secondary">Nothing shared yet in these record types.</Typography> : null}
      {items.map((item) => (
        <Card key={item.recordId} variant="outlined">
          <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.5 }}>
              <Chip size="small" label={RECORD_TYPE_LABELS[item.type]} />
              <Typography variant="caption" color="text.secondary">
                {item.occurredAt ? localDay(item.occurredAt) : ''}
              </Typography>
              <Box sx={{ flex: 1 }} />
              {item.hasFile ? (
                <Button size="small" disabled={open.isPending} onClick={() => open.mutate(item)}>
                  Open file
                </Button>
              ) : null}
            </Stack>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {item.title}
            </Typography>
            {item.summary ? (
              <Typography variant="body2" color="text.secondary">
                {item.summary}
              </Typography>
            ) : null}
            {item.type === 'CONSULT_NOTE' && typeof item.details.advice === 'string' ? (
              <Typography variant="body2" color="text.secondary">
                Advice: {item.details.advice}
              </Typography>
            ) : null}
          </CardContent>
        </Card>
      ))}
    </Stack>
  );
}

/**
 * Work 180: records patients share with this doctor (Work 179) — only while shared, only the
 * record types they chose; every look is logged and shown to the patient.
 */
export function DoctorSharedRecordsPage() {
  const portal = usePortal();
  const [selected, setSelected] = useState<SharedPatient | null>(null);
  const patients = useQuery({ queryKey: ['doctor', 'records', 'patients'], queryFn: () => consultationsService.sharedPatients() });
  return (
    <>
      <PageHeader portalName={portal.title} title="Shared records" subtitle="Patients who share their health records with you, for the time and the records they chose." />
      {patients.isLoading ? <Skeleton variant="rounded" height={160} /> : null}
      {patients.error ? <Alert severity="error">{consultationErrorMessage(patients.error, 'The list could not be loaded.')}</Alert> : null}
      {patients.data && patients.data.length === 0 ? <Alert severity="info">No patient shares records with you right now. Patients share them from the PharmaLink app.</Alert> : null}
      <Grid container spacing={2}>
        <Grid item xs={12} md={4}>
          <Stack spacing={1}>
            {(patients.data ?? []).map((p) => (
              <Card key={p.consentId} variant="outlined" sx={{ borderColor: selected?.consentId === p.consentId ? 'primary.main' : undefined }}>
                <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {p.patient.phone ?? p.patient.email ?? 'Patient'}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                    {p.recordTypes.map((t) => RECORD_TYPE_LABELS[t as TimelineItem['type']] ?? t).join(', ')} · until {localDay(p.validUntil)}
                  </Typography>
                  <Button size="small" sx={{ mt: 0.5 }} variant={selected?.consentId === p.consentId ? 'contained' : 'outlined'} onClick={() => setSelected(p)}>
                    View records
                  </Button>
                </CardContent>
              </Card>
            ))}
          </Stack>
        </Grid>
        <Grid item xs={12} md={8}>
          {selected ? <Timeline key={selected.consentId} patient={selected} /> : null}
        </Grid>
      </Grid>
    </>
  );
}
