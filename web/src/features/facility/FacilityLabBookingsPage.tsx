import { useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  MenuItem,
  Skeleton,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import type { GridColDef } from '@mui/x-data-grid';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PageHeader } from '@/components/common/PageHeader';
import { DataTable } from '@/components/common/DataTable';
import { StatusChip } from '@/components/common/StatusChip';
import { useAuth } from '@/context/AuthContext';
import { useNotify } from '@/context/NotificationContext';
import { usePortal } from '@/hooks/usePortal';
import { appointmentTimeLabel, feeLabel } from '@/services/adminDoctors.service';
import { offersServices } from '@/services/facilityPortal.service';
import {
  addressLabel,
  canIssueResults,
  facilityLabService,
  labErrorMessage,
  MODE_LABELS,
  nextSteps,
  REASON_STEPS,
  resultProblem,
  STEP_LABELS,
  windowLabel,
  type Analyte,
  type LabBookingDetail,
  type LabBookingRow,
} from '@/services/facilityLab.service';
import { facilityErrorMessage, useFacilityProfile } from './useFacility';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Addis_Ababa' }).format(new Date());
const plusDays = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const BOOKINGS_KEY = ['facility', 'lab', 'bookings'] as const;
const FLAGS = ['NORMAL', 'HIGH', 'LOW', 'CRITICAL'] as const;

/** One test's result: a file and/or values; issuing again corrects it as a new version. */
function ResultForm({ bookingId, itemId, onIssued }: { bookingId: string; itemId: string; onIssued: (b: LabBookingDetail) => void }) {
  const notify = useNotify();
  const [file, setFile] = useState<File | null>(null);
  const [analytes, setAnalytes] = useState<Analyte[]>([{ name: '', value: '', unit: '', referenceRange: '', flag: null }]);
  const problem = resultProblem({ file, analytes });
  const issue = useMutation({
    mutationFn: async () => {
      const storageRef = file ? await facilityLabService.uploadResultFile(bookingId, itemId, file) : undefined;
      return facilityLabService.issueResult(bookingId, itemId, { storageRef, analytes });
    },
    onSuccess: (r) => {
      notify(r.version > 1 ? `Corrected result issued (version ${r.version}). The patient is told.` : 'Result issued.');
      onIssued(r.booking);
    },
    onError: (e) => notify(labErrorMessage(e, 'The result could not be issued.'), 'error'),
  });
  const setA = (i: number, key: keyof Analyte, value: string) => setAnalytes((list) => list.map((a, j) => (j === i ? { ...a, [key]: value || null } : a)));
  return (
    <Stack spacing={1} sx={{ mt: 1, p: 1.5, bgcolor: 'action.hover', borderRadius: 1 }}>
      <Button component="label" size="small" variant="outlined" sx={{ alignSelf: 'flex-start' }}>
        {file ? `File: ${file.name}` : 'Attach result file (PDF, JPEG, PNG)'}
        <input hidden type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </Button>
      {analytes.map((a, i) => (
        <Stack key={i} direction={{ xs: 'column', md: 'row' }} spacing={1} alignItems={{ md: 'center' }}>
          <TextField size="small" label="Value name" value={a.name} onChange={(e) => setA(i, 'name', e.target.value)} inputProps={{ maxLength: 120 }} />
          <TextField size="small" label="Value" value={a.value ?? ''} onChange={(e) => setA(i, 'value', e.target.value)} inputProps={{ maxLength: 60 }} sx={{ maxWidth: { md: 120 } }} />
          <TextField size="small" label="Unit" value={a.unit ?? ''} onChange={(e) => setA(i, 'unit', e.target.value)} inputProps={{ maxLength: 30 }} sx={{ maxWidth: { md: 100 } }} />
          <TextField size="small" label="Reference range" value={a.referenceRange ?? ''} onChange={(e) => setA(i, 'referenceRange', e.target.value)} inputProps={{ maxLength: 60 }} sx={{ maxWidth: { md: 150 } }} />
          <TextField select size="small" label="Flag" value={a.flag ?? ''} onChange={(e) => setA(i, 'flag', e.target.value)} sx={{ minWidth: 110 }}>
            <MenuItem value="">—</MenuItem>
            {FLAGS.map((f) => (
              <MenuItem key={f} value={f}>
                {f.toLowerCase()}
              </MenuItem>
            ))}
          </TextField>
          <IconButton aria-label="Remove value" size="small" onClick={() => setAnalytes((list) => (list.length > 1 ? list.filter((_x, j) => j !== i) : list))}>
            <DeleteOutlineRoundedIcon fontSize="small" />
          </IconButton>
        </Stack>
      ))}
      <Stack direction="row" spacing={1} alignItems="center">
        <Button size="small" startIcon={<AddRoundedIcon />} onClick={() => setAnalytes((list) => [...list, { name: '', value: '', unit: '', referenceRange: '', flag: null }])} disabled={analytes.length >= 60}>
          Add value
        </Button>
        <Box sx={{ flex: 1 }} />
        {problem ? <Typography variant="caption" color="text.secondary">{problem}</Typography> : null}
        <Button size="small" variant="contained" disabled={!!problem || issue.isPending} onClick={() => issue.mutate()}>
          Issue result
        </Button>
      </Stack>
    </Stack>
  );
}

function BookingDialog({ row, writable, onClose }: { row: LabBookingRow; writable: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const notify = useNotify();
  const detail = useQuery({ queryKey: [...BOOKINGS_KEY, 'detail', row.bookingId], queryFn: () => facilityLabService.booking(row.bookingId) });
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [openForm, setOpenForm] = useState<string | null>(null);
  const refresh = (b?: LabBookingDetail) => {
    if (b) qc.setQueryData([...BOOKINGS_KEY, 'detail', row.bookingId], b);
    qc.invalidateQueries({ queryKey: BOOKINGS_KEY });
  };
  const step = useMutation({
    mutationFn: (input: { step: string; reason?: string }) => facilityLabService.step(row.bookingId, input.step, input.reason),
    onSuccess: (b, input) => {
      refresh(b);
      setReasonFor(null);
      setReason('');
      notify(`${STEP_LABELS[input.step] ?? 'Done'}: saved.`);
    },
    onError: (e) => {
      refresh();
      notify(labErrorMessage(e, 'That step could not be saved.'), 'error');
    },
  });
  const open = useMutation({
    mutationFn: (resultId: string) => facilityLabService.resultLink(row.bookingId, resultId),
    onSuccess: (link) => window.open(link.url, '_blank', 'noopener'),
    onError: (e) => notify(labErrorMessage(e, 'The file could not be opened.'), 'error'),
  });
  const b = detail.data;
  const steps = b ? nextSteps(b) : [];
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle>
        {row.bookingNumber} · {MODE_LABELS[row.fulfillmentMode]}
      </DialogTitle>
      <DialogContent dividers>
        {detail.isLoading ? <Skeleton variant="rounded" height={160} /> : null}
        {detail.error ? <Alert severity="error">{labErrorMessage(detail.error, 'The booking could not be loaded.')}</Alert> : null}
        {b ? (
          <Stack spacing={1.5}>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
              <StatusChip status={b.status.toLowerCase()} />
              {b.scheduledAt ? <Typography variant="body2">{appointmentTimeLabel(b.scheduledAt)}</Typography> : null}
              <Typography variant="body2" color="text.secondary">
                Patient: {row.patient.phone ?? row.patient.email ?? '—'}
              </Typography>
            </Stack>
            {b.cancelReason ? <Alert severity="warning">Reason: {b.cancelReason}</Alert> : null}
            {b.homeCollection ? (
              <Alert severity="info" icon={false}>
                <Typography variant="body2">
                  Home visit {windowLabel(b.homeCollection.windowStart, b.homeCollection.windowEnd)} · {b.homeCollection.status.toLowerCase().replace(/_/g, ' ')}
                </Typography>
                <Typography variant="body2">
                  {b.homeCollection.address?.recipientName ?? ''} {b.homeCollection.address?.recipientPhone ? `(${b.homeCollection.address.recipientPhone})` : ''} — {addressLabel(b.homeCollection.address)}
                </Typography>
                {b.homeCollection.failReason ? <Typography variant="body2">Failed: {b.homeCollection.failReason}</Typography> : null}
              </Alert>
            ) : null}
            {row.notes ? <Typography variant="body2">Patient’s note: {row.notes}</Typography> : null}
            {writable && steps.length > 0 ? (
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                {steps.map((s) => (
                  <Button
                    key={s}
                    size="small"
                    variant={REASON_STEPS.has(s) ? 'outlined' : 'contained'}
                    color={REASON_STEPS.has(s) ? 'error' : 'primary'}
                    disabled={step.isPending}
                    onClick={() => (REASON_STEPS.has(s) ? setReasonFor(s) : step.mutate({ step: s }))}
                  >
                    {STEP_LABELS[s]}
                  </Button>
                ))}
              </Stack>
            ) : null}
            {reasonFor ? (
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                <TextField size="small" fullWidth autoFocus label={`Reason (${STEP_LABELS[reasonFor].toLowerCase()}) — the patient sees it`} value={reason} onChange={(e) => setReason(e.target.value)} inputProps={{ maxLength: 500 }} />
                <Button variant="contained" color="error" disabled={reason.trim().length < 3 || step.isPending} onClick={() => step.mutate({ step: reasonFor, reason })}>
                  Confirm
                </Button>
                <Button onClick={() => setReasonFor(null)}>Back</Button>
              </Stack>
            ) : null}
            <Divider />
            {b.items.map((item) => (
              <Box key={item.itemId}>
                <Stack direction="row" spacing={1} alignItems="center">
                  <Typography variant="subtitle2" sx={{ flex: 1 }}>
                    {item.name}
                  </Typography>
                  <StatusChip status={item.status.toLowerCase()} />
                  {writable && canIssueResults(b.status) && item.status !== 'CANCELLED' ? (
                    <Button size="small" onClick={() => setOpenForm(openForm === item.itemId ? null : item.itemId)}>
                      {item.results.length > 0 ? 'Correct result' : 'Enter result'}
                    </Button>
                  ) : null}
                </Stack>
                {item.results.map((r) => (
                  <Stack key={r.resultId} direction="row" spacing={1} alignItems="center" sx={{ mt: 0.5, pl: 1 }} flexWrap="wrap" useFlexGap>
                    <Chip size="small" label={`v${r.version}`} color={r.status === 'READY' ? 'success' : 'default'} variant={r.status === 'READY' ? 'filled' : 'outlined'} />
                    {r.status === 'AMENDED' ? <Typography variant="caption">corrected later</Typography> : null}
                    <Typography variant="body2" color="text.secondary">
                      {r.analytes.map((a) => `${a.name}${a.value ? ` ${a.value}` : ''}${a.unit ? ` ${a.unit}` : ''}${a.flag && a.flag !== 'NORMAL' ? ` (${a.flag.toLowerCase()})` : ''}`).join(' · ') || 'File only'}
                    </Typography>
                    {r.hasFile ? (
                      <Button size="small" disabled={open.isPending} onClick={() => open.mutate(r.resultId)}>
                        Open file
                      </Button>
                    ) : null}
                  </Stack>
                ))}
                {openForm === item.itemId ? (
                  <ResultForm
                    bookingId={row.bookingId}
                    itemId={item.itemId}
                    onIssued={(nb) => {
                      refresh(nb);
                      setOpenForm(null);
                    }}
                  />
                ) : null}
              </Box>
            ))}
          </Stack>
        ) : null}
      </DialogContent>
      <DialogActions>
        <Typography variant="caption" color="text.secondary" sx={{ flex: 1, pl: 2 }}>
          Every file opened is logged. A correction keeps the earlier version.
        </Typography>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * Work 175: a lab's bookings (Works 172–174): the day's steps at the centre or at home, and
 * results per test — a file and/or values — issued as versions, with logged file links.
 */
export function FacilityLabBookingsPage() {
  const portal = usePortal();
  const { can } = useAuth();
  const profile = useFacilityProfile();
  const p = profile.data;
  const allowed = offersServices(p?.type);
  const writable = can('facility:manage') && p?.status !== 'SUSPENDED' && allowed;
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(plusDays(today(), 7));
  const [status, setStatus] = useState('');
  const [selected, setSelected] = useState<LabBookingRow | null>(null);
  const range = useMemo(() => ({ from, to: to < from ? from : to, status: status || undefined }), [from, to, status]);
  const bookings = useQuery({ queryKey: [...BOOKINGS_KEY, range], queryFn: () => facilityLabService.bookings(range), enabled: allowed });

  const columns: GridColDef<LabBookingRow>[] = [
    { field: 'scheduledAt', headerName: 'When', width: 170, valueFormatter: (v: string | null) => (v ? appointmentTimeLabel(v) : '—') },
    { field: 'bookingNumber', headerName: 'Booking', width: 170 },
    { field: 'fulfillmentMode', headerName: 'Where', width: 140, valueFormatter: (v: 'AT_CENTER' | 'HOME_COLLECTION') => MODE_LABELS[v] },
    { field: 'items', headerName: 'Tests', flex: 1, minWidth: 200, valueGetter: (_v, row) => row.items.map((i) => i.name).join(', ') },
    { field: 'patient', headerName: 'Patient', width: 160, valueGetter: (_v, row) => row.patient.phone ?? row.patient.email ?? '—' },
    { field: 'status', headerName: 'Status', width: 150, renderCell: ({ value }) => <StatusChip status={String(value).toLowerCase()} /> },
    { field: 'totalPrice', headerName: 'To pay', width: 120, valueGetter: (_v, row) => feeLabel(row.totalPrice, row.currency) },
  ];

  return (
    <>
      <PageHeader portalName={portal.title} title="Lab bookings" subtitle="Check patients in, record samples and issue results. Open a booking to act on it." />
      {profile.isLoading ? <Skeleton variant="rounded" height={200} /> : null}
      {profile.error ? <Alert severity="error">{facilityErrorMessage(profile.error, 'Your facility could not be loaded.')}</Alert> : null}
      {p && !allowed ? <Alert severity="info">Only laboratories and diagnostic centres take lab bookings.</Alert> : null}
      {p && allowed ? (
        <>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mb: 2 }}>
            <TextField size="small" type="date" label="From" value={from} onChange={(e) => setFrom(e.target.value)} InputLabelProps={{ shrink: true }} />
            <TextField size="small" type="date" label="To" value={to} onChange={(e) => setTo(e.target.value)} InputLabelProps={{ shrink: true }} />
            <TextField select size="small" label="Status" value={status} onChange={(e) => setStatus(e.target.value)} sx={{ minWidth: 180 }}>
              <MenuItem value="">Any</MenuItem>
              {['CONFIRMED', 'CHECKED_IN', 'SAMPLE_COLLECTED', 'PROCESSING', 'RESULT_READY', 'CANCELLED', 'NO_SHOW', 'SAMPLE_REJECTED'].map((s) => (
                <MenuItem key={s} value={s}>
                  {s.toLowerCase().replace(/_/g, ' ')}
                </MenuItem>
              ))}
            </TextField>
          </Stack>
          {bookings.error ? <Alert severity="error">{labErrorMessage(bookings.error, 'The bookings could not be loaded.')}</Alert> : null}
          <DataTable
            rows={bookings.data ?? []}
            loading={bookings.isLoading}
            columns={columns as GridColDef[]}
            getRowId={(row) => (row as LabBookingRow).bookingId}
            onRowClick={(row) => setSelected(row as LabBookingRow)}
            emptyTitle="No bookings in these dates"
            emptyDescription="Bookings patients make for your tests appear here."
          />
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
            Patients pay at the centre, or to the collector for a home visit. A range is at most 31 days.
          </Typography>
        </>
      ) : null}
      {selected ? <BookingDialog row={selected} writable={writable} onClose={() => setSelected(null)} /> : null}
    </>
  );
}
