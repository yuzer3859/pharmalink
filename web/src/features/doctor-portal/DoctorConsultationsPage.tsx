import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Divider,
  Grid,
  IconButton,
  MenuItem,
  Skeleton,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import AttachFileRoundedIcon from '@mui/icons-material/AttachFileRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import SendRoundedIcon from '@mui/icons-material/SendRounded';
import VideocamRoundedIcon from '@mui/icons-material/VideocamRounded';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PageHeader } from '@/components/common/PageHeader';
import { StatusChip } from '@/components/common/StatusChip';
import { useNotify } from '@/context/NotificationContext';
import { usePortal } from '@/hooks/usePortal';
import { addDays, doctorPortalService, localDay, localTime, localToday } from '@/services/doctorPortal.service';
import {
  consultationErrorMessage,
  consultationsService,
  emptyLine,
  medicineName,
  prescriptionProblem,
  STATUS_LABELS,
  type Consultation,
  type MedicineHit,
  type PrescriptionLineForm,
} from '@/services/consultations.service';

const KEY = ['doctor', 'consultation'] as const;

function MedicinePicker({ value, onChange }: { value: MedicineHit | null; onChange: (m: MedicineHit | null) => void }) {
  const [text, setText] = useState('');
  const { data, isFetching } = useQuery({ queryKey: ['doctor', 'medicines', text], queryFn: () => consultationsService.searchMedicines(text), enabled: text.trim().length >= 2 });
  return (
    <Autocomplete
      size="small"
      sx={{ flex: 2, minWidth: 220 }}
      options={data ?? []}
      loading={isFetching}
      value={value}
      filterOptions={(x) => x}
      getOptionLabel={(m) => medicineName(m)}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      onChange={(_e, m) => onChange(m)}
      onInputChange={(_e, v) => setText(v)}
      renderInput={(params) => <TextField {...params} label="Medicine" placeholder="Type 2 letters" />}
    />
  );
}

function PrescribeForm({ sessionId, onIssued }: { sessionId: string; onIssued: () => void }) {
  const notify = useNotify();
  const [lines, setLines] = useState<PrescriptionLineForm[]>([emptyLine()]);
  const [validDays, setValidDays] = useState(30);
  const problem = prescriptionProblem(lines);
  const set = (i: number, patch: Partial<PrescriptionLineForm>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const issue = useMutation({
    mutationFn: () => consultationsService.prescribe(sessionId, lines, validDays),
    onSuccess: () => {
      notify('E-prescription issued. The patient can order it now.');
      setLines([emptyLine()]);
      onIssued();
    },
    onError: (e) => notify(consultationErrorMessage(e, 'The e-prescription could not be issued.'), 'error'),
  });
  return (
    <Stack spacing={1.25}>
      {lines.map((l, i) => (
        <Stack key={i} direction={{ xs: 'column', md: 'row' }} spacing={1} alignItems={{ md: 'center' }}>
          <MedicinePicker value={l.medicine} onChange={(medicine) => set(i, { medicine })} />
          <TextField size="small" label="Quantity" value={l.quantity} onChange={(e) => set(i, { quantity: e.target.value })} inputProps={{ inputMode: 'numeric' }} sx={{ width: { md: 100 } }} />
          <TextField size="small" label="Refills" value={l.refills} onChange={(e) => set(i, { refills: e.target.value })} inputProps={{ inputMode: 'numeric' }} sx={{ width: { md: 90 } }} />
          <TextField size="small" label="How to take it" value={l.instructions} onChange={(e) => set(i, { instructions: e.target.value })} inputProps={{ maxLength: 300 }} sx={{ flex: 2 }} />
          <IconButton aria-label="Remove medicine" size="small" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((_x, j) => j !== i) : ls))}>
            <DeleteOutlineRoundedIcon fontSize="small" />
          </IconButton>
        </Stack>
      ))}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
        <Button size="small" startIcon={<AddRoundedIcon />} disabled={lines.length >= 10} onClick={() => setLines((ls) => [...ls, emptyLine()])}>
          Add medicine
        </Button>
        <TextField select size="small" label="Valid for" value={validDays} onChange={(e) => setValidDays(Number(e.target.value))} sx={{ minWidth: 130 }}>
          {[7, 14, 30, 60, 90].map((d) => (
            <MenuItem key={d} value={d}>
              {d} days
            </MenuItem>
          ))}
        </TextField>
        <Box sx={{ flex: 1 }} />
        {problem ? (
          <Typography variant="caption" color="text.secondary">
            {problem}
          </Typography>
        ) : null}
        <Button variant="contained" size="small" disabled={!!problem || issue.isPending} onClick={() => issue.mutate()}>
          Issue e-prescription
        </Button>
      </Stack>
      <Typography variant="caption" color="text.secondary">
        Once issued it cannot be changed; issue a new one instead. Pharmacies supply it at checkout like any approved prescription.
      </Typography>
    </Stack>
  );
}

function Room({ appointmentId }: { appointmentId: string }) {
  const qc = useQueryClient();
  const notify = useNotify();
  const [text, setText] = useState('');
  const [notes, setNotes] = useState({ diagnosis: '', notes: '', advice: '' });
  const fileInput = useRef<HTMLInputElement>(null);
  const session = useQuery({ queryKey: [...KEY, appointmentId], queryFn: () => consultationsService.open(appointmentId), refetchInterval: 15_000 });
  const s = session.data;
  const messages = useQuery({ queryKey: [...KEY, 'messages', s?.sessionId], queryFn: () => consultationsService.messages(s!.sessionId), enabled: !!s, refetchInterval: s?.canChat ? 4_000 : false });
  const latest = s?.notes?.at(-1);
  useEffect(() => {
    if (latest) setNotes({ diagnosis: latest.diagnosis ?? '', notes: latest.notes ?? '', advice: latest.advice ?? '' });
  }, [latest?.noteId]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = (next?: Consultation) => {
    if (next) qc.setQueryData([...KEY, appointmentId], next);
    else qc.invalidateQueries({ queryKey: [...KEY, appointmentId] });
    qc.invalidateQueries({ queryKey: ['doctor', 'appointments'] });
  };
  const control = useMutation({
    mutationFn: (action: 'join' | 'start' | 'end') => consultationsService[action](s!.sessionId),
    onSuccess: (next, action) => {
      refresh(next);
      if (action === 'start') notify('Consultation started. The patient is told to join.');
      if (action === 'end') notify('Consultation ended. The appointment is completed.');
    },
    onError: (e) => notify(consultationErrorMessage(e, 'That could not be done.'), 'error'),
  });
  const send = useMutation({
    mutationFn: async (file?: File) => {
      const attachmentRef = file ? await consultationsService.uploadFile(s!.sessionId, file) : undefined;
      return consultationsService.send(s!.sessionId, { body: file ? undefined : text, attachmentRef });
    },
    onSuccess: (_m, file) => {
      if (!file) setText('');
      qc.invalidateQueries({ queryKey: [...KEY, 'messages', s?.sessionId] });
    },
    onError: (e) => notify(consultationErrorMessage(e, 'The message could not be sent.'), 'error'),
  });
  // Work 191: the video room opens in a new tab (opened on the click, so it is not blocked).
  const video = useMutation({
    mutationFn: async () => {
      const tab = window.open('', '_blank');
      try {
        const link = await consultationsService.videoLink(s!.sessionId);
        if (tab) {
          tab.opener = null;
          tab.location.href = link.url;
        } else {
          window.location.assign(link.url);
        }
      } catch (error) {
        tab?.close();
        throw error;
      }
    },
    onError: (e) => notify(consultationErrorMessage(e, 'The video call could not be opened.'), 'error'),
  });
  const openFile = useMutation({
    mutationFn: (messageId: string) => consultationsService.attachmentLink(s!.sessionId, messageId),
    onSuccess: (link) => window.open(link.url, '_blank', 'noopener'),
    onError: (e) => notify(consultationErrorMessage(e, 'The file could not be opened.'), 'error'),
  });
  const save = useMutation({
    mutationFn: () => consultationsService.saveNotes(s!.sessionId, notes),
    onSuccess: (r) => {
      refresh(r.session);
      notify(r.version > 1 ? `Notes saved (version ${r.version}).` : 'Notes saved.');
    },
    onError: (e) => notify(consultationErrorMessage(e, 'The notes could not be saved.'), 'error'),
  });

  if (session.isLoading) return <Skeleton variant="rounded" height={300} />;
  if (session.error || !s) return <Alert severity="error">{consultationErrorMessage(session.error, 'The consultation could not be opened.')}</Alert>;
  const clinicalOpen = s.status === 'IN_PROGRESS' || (s.status === 'ENDED' && s.canPrescribe);

  return (
    <Grid container spacing={2}>
      <Grid item xs={12} md={7}>
        <Card variant="outlined">
          <CardContent>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }} flexWrap="wrap" useFlexGap>
              <Typography variant="h6">
                {localDay(s.scheduledStart)}, {localTime(s.scheduledStart)}–{localTime(s.scheduledEnd)}
              </Typography>
              <Chip size="small" label={STATUS_LABELS[s.status]} color={s.status === 'IN_PROGRESS' ? 'success' : 'default'} />
              <Box sx={{ flex: 1 }} />
              {['SCHEDULED', 'WAITING'].includes(s.status) && !s.canStart ? (
                <Typography variant="caption" color="text.secondary">
                  Opens at {localTime(s.opensAt)}
                </Typography>
              ) : null}
              {s.canStart ? (
                <Button variant="contained" size="small" disabled={control.isPending} onClick={() => control.mutate('start')}>
                  Start consultation
                </Button>
              ) : null}
              {s.canEnd ? (
                <Button variant="outlined" color="warning" size="small" disabled={control.isPending} onClick={() => control.mutate('end')}>
                  End consultation
                </Button>
              ) : null}
            </Stack>
            {s.video.available ? (
              <Alert
                severity="success"
                icon={<VideocamRoundedIcon />}
                sx={{ mb: 1.5 }}
                action={
                  s.canChat ? (
                    <Button color="inherit" size="small" disabled={video.isPending} onClick={() => video.mutate()}>
                      Join video call
                    </Button>
                  ) : undefined
                }
              >
                {s.canChat ? 'Video is available: the call opens in a new tab. The chat stays here for files and notes.' : 'Video opens with the room, 15 minutes before the appointment.'}
              </Alert>
            ) : (
              <Alert severity="info" sx={{ mb: 1.5 }}>
                Video calls are not available yet. This consultation runs as chat; you and the patient can share photos and documents.
              </Alert>
            )}
            <Box sx={{ height: 340, overflowY: 'auto', bgcolor: 'action.hover', borderRadius: 1, p: 1.5 }} aria-live="polite">
              {(messages.data ?? []).length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  No messages yet.
                </Typography>
              ) : null}
              <Stack spacing={1}>
                {(messages.data ?? []).map((m) => (
                  <Box key={m.messageId} sx={{ alignSelf: m.mine ? 'flex-end' : 'flex-start', maxWidth: '80%', bgcolor: m.mine ? 'primary.main' : 'background.paper', color: m.mine ? 'primary.contrastText' : 'text.primary', px: 1.5, py: 1, borderRadius: 2 }}>
                    {m.body ? <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{m.body}</Typography> : null}
                    {m.hasAttachment ? (
                      <Button size="small" color="inherit" startIcon={<AttachFileRoundedIcon />} onClick={() => openFile.mutate(m.messageId)}>
                        Open file
                      </Button>
                    ) : null}
                    <Typography variant="caption" sx={{ opacity: 0.7, display: 'block' }}>
                      {m.mine ? 'You' : 'Patient'} · {localTime(m.sentAt)}
                    </Typography>
                  </Box>
                ))}
              </Stack>
            </Box>
            {s.canChat ? (
              <Stack direction="row" spacing={1} sx={{ mt: 1.5 }}>
                <IconButton aria-label="Attach a file" onClick={() => fileInput.current?.click()} disabled={send.isPending}>
                  <AttachFileRoundedIcon />
                </IconButton>
                <input
                  ref={fileInput}
                  hidden
                  type="file"
                  accept="application/pdf,image/jpeg,image/png"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) send.mutate(f);
                    e.target.value = '';
                  }}
                />
                <TextField
                  size="small"
                  fullWidth
                  placeholder="Write a message"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && text.trim()) {
                      e.preventDefault();
                      send.mutate(undefined);
                    }
                  }}
                  inputProps={{ maxLength: 2000 }}
                />
                <IconButton aria-label="Send" color="primary" disabled={!text.trim() || send.isPending} onClick={() => send.mutate(undefined)}>
                  <SendRoundedIcon />
                </IconButton>
              </Stack>
            ) : (
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                {s.status === 'ENDED' ? 'The consultation has ended; the chat is read-only.' : s.status === 'CANCELLED' ? 'The appointment was cancelled.' : 'The chat opens 15 minutes before the appointment.'}
              </Typography>
            )}
          </CardContent>
        </Card>
      </Grid>
      <Grid item xs={12} md={5}>
        <Stack spacing={2}>
          <Card variant="outlined">
            <CardContent>
              <Typography variant="subtitle1" gutterBottom>
                Notes
              </Typography>
              <Stack spacing={1.25}>
                <TextField size="small" label="Diagnosis (the patient sees it)" value={notes.diagnosis} onChange={(e) => setNotes((n) => ({ ...n, diagnosis: e.target.value }))} inputProps={{ maxLength: 1000 }} disabled={!clinicalOpen} />
                <TextField size="small" label="Clinical notes (only you)" multiline minRows={3} value={notes.notes} onChange={(e) => setNotes((n) => ({ ...n, notes: e.target.value }))} inputProps={{ maxLength: 8000 }} disabled={!clinicalOpen} />
                <TextField size="small" label="Advice (the patient sees it)" multiline minRows={2} value={notes.advice} onChange={(e) => setNotes((n) => ({ ...n, advice: e.target.value }))} inputProps={{ maxLength: 4000 }} disabled={!clinicalOpen} />
                <Stack direction="row" spacing={1} alignItems="center">
                  <Typography variant="caption" color="text.secondary" sx={{ flex: 1 }}>
                    {latest ? `Version ${latest.version}. Every save keeps the earlier versions.` : 'The patient sees the diagnosis and advice once the consultation ends.'}
                  </Typography>
                  <Button size="small" variant="contained" disabled={!clinicalOpen || save.isPending || !(notes.diagnosis.trim() || notes.notes.trim() || notes.advice.trim())} onClick={() => save.mutate()}>
                    Save notes
                  </Button>
                </Stack>
              </Stack>
            </CardContent>
          </Card>
          <Card variant="outlined">
            <CardContent>
              <Typography variant="subtitle1" gutterBottom>
                E-prescriptions
              </Typography>
              {s.ePrescriptions.map((e) => (
                <Box key={e.ePrescriptionId} sx={{ mb: 1 }}>
                  <Typography variant="caption" color="text.secondary">
                    Issued {localDay(e.issuedAt)}, {localTime(e.issuedAt)}
                    {e.validUntil ? ` · valid until ${localDay(e.validUntil)}` : ''}
                  </Typography>
                  {e.items.map((it) => (
                    <Typography key={it.catalogProductId} variant="body2">
                      {it.productName} × {it.quantity}
                      {it.refills ? ` (+${it.refills} refills)` : ''} — {it.instructions}
                    </Typography>
                  ))}
                  <Divider sx={{ mt: 1 }} />
                </Box>
              ))}
              {s.canPrescribe ? (
                <PrescribeForm sessionId={s.sessionId} onIssued={() => refresh()} />
              ) : (
                <Typography variant="caption" color="text.secondary">
                  {s.ePrescriptions.length === 0 ? 'You can prescribe once the consultation has started, and up to 7 days after it.' : ''}
                </Typography>
              )}
            </CardContent>
          </Card>
        </Stack>
      </Grid>
    </Grid>
  );
}

/**
 * Work 180: the doctor's online consultations (Works 177–178): video appointments from yesterday
 * for two weeks; opening one shows the room — chat with files, Start and End, versioned notes and
 * e-prescriptions. Video waits for a media provider, so consultations run as chat.
 */
export function DoctorConsultationsPage() {
  const portal = usePortal();
  const [params, setParams] = useSearchParams();
  const selected = params.get('appointment');
  const from = addDays(localToday(), -1);
  const to = addDays(localToday(), 14);
  const list = useQuery({ queryKey: ['doctor', 'appointments', from, to], queryFn: () => doctorPortalService.appointments(from, to) });
  const video = useMemo(() => (list.data ?? []).filter((a) => a.appointmentType === 'TELEMEDICINE' && !['CANCELLED', 'RESCHEDULED', 'EXPIRED'].includes(a.status)), [list.data]);

  return (
    <>
      <PageHeader portalName={portal.title} title="Consultations" subtitle="Your video appointments. Open one to chat with the patient, write notes and issue e-prescriptions." />
      <Grid container spacing={2}>
        <Grid item xs={12} lg={selected ? 3 : 12}>
          {list.isLoading ? <Skeleton variant="rounded" height={160} /> : null}
          {list.error ? <Alert severity="error">{consultationErrorMessage(list.error, 'Your appointments could not be loaded.')}</Alert> : null}
          {list.data && video.length === 0 ? <Alert severity="info">No video appointments from yesterday to the next two weeks.</Alert> : null}
          <Stack spacing={1}>
            {video.map((a) => (
              <Card key={a.appointmentId} variant="outlined" sx={{ borderColor: selected === a.appointmentId ? 'primary.main' : undefined }}>
                <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <Box sx={{ flex: 1 }}>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {localDay(a.startsAt)}, {localTime(a.startsAt)}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {a.patient.phone ?? a.patient.email ?? 'Patient'}
                        {a.reasonNote ? ` · ${a.reasonNote}` : ''}
                      </Typography>
                    </Box>
                    <StatusChip status={a.status.toLowerCase()} />
                    <Button size="small" variant={selected === a.appointmentId ? 'contained' : 'outlined'} onClick={() => setParams({ appointment: a.appointmentId })}>
                      Open
                    </Button>
                  </Stack>
                </CardContent>
              </Card>
            ))}
          </Stack>
        </Grid>
        {selected ? (
          <Grid item xs={12} lg={9}>
            <Room key={selected} appointmentId={selected} />
          </Grid>
        ) : null}
      </Grid>
    </>
  );
}
