import { useMemo, useState } from 'react';
import { Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, FormGroup, MenuItem, Skeleton, Stack, TextField, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import type { GridColDef } from '@mui/x-data-grid';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PageHeader } from '@/components/common/PageHeader';
import { DataTable } from '@/components/common/DataTable';
import { StatusChip } from '@/components/common/StatusChip';
import { useAuth } from '@/context/AuthContext';
import { useNotify } from '@/context/NotificationContext';
import { usePortal } from '@/hooks/usePortal';
import { appointmentTimeLabel } from '@/services/adminDoctors.service';
import { offersServices, type FacilityLocation } from '@/services/facilityPortal.service';
import { facilityLabService, labErrorMessage, MODE_LABELS, slotProblem, WEEKDAYS, type LabSlot, type SlotForm, type SlotMode } from '@/services/facilityLab.service';
import { facilityErrorMessage, useFacilityProfile } from './useFacility';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Addis_Ababa' }).format(new Date());
const plusDays = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const SLOTS_KEY = ['facility', 'lab', 'slots'] as const;

function SlotsDialog({ locations, onClose }: { locations: FacilityLocation[]; onClose: () => void }) {
  const qc = useQueryClient();
  const notify = useNotify();
  const [form, setForm] = useState<SlotForm>({
    locationId: locations[0]?.locationId ?? '',
    mode: 'AT_CENTER',
    fromDate: today(),
    toDate: plusDays(today(), 13),
    weekdays: [1, 2, 3, 4, 5, 6],
    startTime: '08:00',
    endTime: '12:00',
    intervalMinutes: '30',
    capacity: '3',
  });
  const save = useMutation({
    mutationFn: (f: SlotForm) => facilityLabService.createSlots(f),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: SLOTS_KEY });
      notify(r.created > 0 ? `${r.created} times added.${r.alreadyThere ? ` ${r.alreadyThere} were already there.` : ''}` : 'Those times were already there.');
      onClose();
    },
    onError: (e) => notify(labErrorMessage(e, 'The times could not be added.'), 'error'),
  });
  const problem = slotProblem(form);
  const set = (key: keyof SlotForm) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const location = locations.find((l) => l.locationId === form.locationId);
  const homeNoMap = form.mode === 'HOME_COLLECTION' && location && (location.lat === null || location.lng === null);
  return (
    <Dialog open onClose={save.isPending ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>Add times</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 0.5 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            <TextField select size="small" fullWidth label="Kind" value={form.mode} onChange={set('mode')}>
              {(Object.keys(MODE_LABELS) as SlotMode[]).map((m) => (
                <MenuItem key={m} value={m}>
                  {MODE_LABELS[m]}
                </MenuItem>
              ))}
            </TextField>
            <TextField select size="small" fullWidth label={form.mode === 'HOME_COLLECTION' ? 'Collectors leave from' : 'Location'} value={form.locationId} onChange={set('locationId')}>
              {locations.map((l) => (
                <MenuItem key={l.locationId} value={l.locationId}>
                  {l.name}
                </MenuItem>
              ))}
            </TextField>
          </Stack>
          {form.mode === 'HOME_COLLECTION' ? (
            <Alert severity={homeNoMap ? 'warning' : 'info'}>
              {homeNoMap ? 'Set this location on the map first (Locations page).' : 'Patients within 15 km of this location can book a visit. “Patients per time” is how many visits your collectors can make in that window.'}
            </Alert>
          ) : null}
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            <TextField size="small" fullWidth type="date" label="First day" value={form.fromDate} onChange={set('fromDate')} InputLabelProps={{ shrink: true }} />
            <TextField size="small" fullWidth type="date" label="Last day" value={form.toDate} onChange={set('toDate')} InputLabelProps={{ shrink: true }} />
          </Stack>
          <FormGroup row>
            {WEEKDAYS.map((d, i) => (
              <FormControlLabel
                key={d}
                label={d}
                control={
                  <Checkbox
                    size="small"
                    checked={form.weekdays.includes(i)}
                    onChange={(e) => setForm((f) => ({ ...f, weekdays: e.target.checked ? [...f.weekdays, i] : f.weekdays.filter((x) => x !== i) }))}
                  />
                }
              />
            ))}
          </FormGroup>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            <TextField size="small" fullWidth type="time" label="From" value={form.startTime} onChange={set('startTime')} InputLabelProps={{ shrink: true }} />
            <TextField size="small" fullWidth type="time" label="Until" value={form.endTime} onChange={set('endTime')} InputLabelProps={{ shrink: true }} />
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            <TextField size="small" fullWidth label="Each time (minutes)" value={form.intervalMinutes} onChange={set('intervalMinutes')} inputProps={{ inputMode: 'numeric' }} />
            <TextField size="small" fullWidth label="Patients per time" value={form.capacity} onChange={set('capacity')} inputProps={{ inputMode: 'numeric' }} />
          </Stack>
          {problem ? <Typography variant="caption" color="text.secondary">{problem}</Typography> : null}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={save.isPending}>
          Cancel
        </Button>
        <Button variant="contained" disabled={!!problem || !!homeNoMap || save.isPending} onClick={() => save.mutate(form)}>
          Add times
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * Work 175: a lab's bookable times (Works 172 and 174): at-centre times and home-collection
 * windows, created in batches, blocked, opened again or removed while empty.
 */
export function FacilityLabTimesPage() {
  const portal = usePortal();
  const { can } = useAuth();
  const notify = useNotify();
  const qc = useQueryClient();
  const profile = useFacilityProfile();
  const p = profile.data;
  const allowed = offersServices(p?.type);
  const writable = can('facility:manage') && p?.status !== 'SUSPENDED' && allowed;
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(plusDays(today(), 7));
  const [mode, setMode] = useState<SlotMode | ''>('');
  const [adding, setAdding] = useState(false);
  const range = useMemo(() => ({ from, to: to < from ? from : to, mode: mode || undefined }), [from, to, mode]);
  const slots = useQuery({ queryKey: [...SLOTS_KEY, range], queryFn: () => facilityLabService.slots(range), enabled: allowed });
  const change = useMutation({
    mutationFn: (input: { slot: LabSlot; action: 'block' | 'unblock' | 'remove' }): Promise<unknown> =>
      input.action === 'remove' ? facilityLabService.removeSlot(input.slot.slotId) : facilityLabService.setBlocked(input.slot.slotId, input.action === 'block'),
    onSuccess: (_r, input) => {
      qc.invalidateQueries({ queryKey: SLOTS_KEY });
      notify(input.action === 'remove' ? 'Time removed.' : input.action === 'block' ? 'Time blocked; its bookings stay.' : 'Time open again.');
    },
    onError: (e) => notify(labErrorMessage(e, 'The time could not be changed.'), 'error'),
  });
  const locationName = (id: string) => p?.locations.find((l) => l.locationId === id)?.name ?? '—';

  const columns: GridColDef<LabSlot>[] = [
    { field: 'startAt', headerName: 'When', width: 170, valueFormatter: (v: string) => appointmentTimeLabel(v) },
    { field: 'mode', headerName: 'Kind', width: 150, valueFormatter: (v: SlotMode) => MODE_LABELS[v] },
    { field: 'locationId', headerName: 'Location', flex: 1, minWidth: 150, valueFormatter: (v: string) => locationName(v) },
    { field: 'bookedCount', headerName: 'Booked', width: 100, valueGetter: (_v, row) => `${row.bookedCount} / ${row.capacity}` },
    { field: 'status', headerName: 'Status', width: 110, renderCell: ({ value }) => <StatusChip status={String(value).toLowerCase()} /> },
    {
      field: 'actions',
      headerName: '',
      width: 190,
      sortable: false,
      renderCell: ({ row }) =>
        writable && new Date(row.startAt) > new Date() ? (
          <Stack direction="row" spacing={1}>
            <Button size="small" disabled={change.isPending} onClick={() => change.mutate({ slot: row, action: row.status === 'BLOCKED' ? 'unblock' : 'block' })}>
              {row.status === 'BLOCKED' ? 'Open' : 'Block'}
            </Button>
            {row.bookedCount === 0 ? (
              <Button size="small" color="error" disabled={change.isPending} onClick={() => change.mutate({ slot: row, action: 'remove' })}>
                Remove
              </Button>
            ) : null}
          </Stack>
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader
        portalName={portal.title}
        title="Lab times"
        subtitle="Times patients can book at your centre, and windows for home sample collection. Addis Ababa time."
        actions={
          writable && p && p.locations.length > 0 ? (
            <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => setAdding(true)}>
              Add times
            </Button>
          ) : undefined
        }
      />
      {profile.isLoading ? <Skeleton variant="rounded" height={200} /> : null}
      {profile.error ? <Alert severity="error">{facilityErrorMessage(profile.error, 'Your facility could not be loaded.')}</Alert> : null}
      {p && !allowed ? <Alert severity="info">Only laboratories and diagnostic centres take lab bookings.</Alert> : null}
      {p && allowed && p.locations.length === 0 ? <Alert severity="info">Add a location first (Locations page).</Alert> : null}
      {p && allowed ? (
        <>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mb: 2 }}>
            <TextField size="small" type="date" label="From" value={from} onChange={(e) => setFrom(e.target.value)} InputLabelProps={{ shrink: true }} />
            <TextField size="small" type="date" label="To" value={to} onChange={(e) => setTo(e.target.value)} InputLabelProps={{ shrink: true }} />
            <TextField select size="small" label="Kind" value={mode} onChange={(e) => setMode(e.target.value as SlotMode | '')} sx={{ minWidth: 180 }}>
              <MenuItem value="">Both</MenuItem>
              <MenuItem value="AT_CENTER">{MODE_LABELS.AT_CENTER}</MenuItem>
              <MenuItem value="HOME_COLLECTION">{MODE_LABELS.HOME_COLLECTION}</MenuItem>
            </TextField>
          </Stack>
          {slots.error ? <Alert severity="error">{labErrorMessage(slots.error, 'The times could not be loaded.')}</Alert> : null}
          <DataTable
            rows={slots.data ?? []}
            loading={slots.isLoading}
            columns={columns as GridColDef[]}
            getRowId={(row) => (row as LabSlot).slotId}
            emptyTitle="No times in these dates"
            emptyDescription="Add times so patients can book tests at your centre or at home."
          />
        </>
      ) : null}
      {adding && p ? <SlotsDialog locations={p.locations} onClose={() => setAdding(false)} /> : null}
    </>
  );
}
