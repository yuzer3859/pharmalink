import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Box, Button, Stack, TextField, Typography, alpha } from '@mui/material';
import LocalPharmacyRoundedIcon from '@mui/icons-material/LocalPharmacyRounded';
import StorefrontRoundedIcon from '@mui/icons-material/StorefrontRounded';
import AdminPanelSettingsRoundedIcon from '@mui/icons-material/AdminPanelSettingsRounded';
import ShieldRoundedIcon from '@mui/icons-material/ShieldRounded';
import AccountBalanceRoundedIcon from '@mui/icons-material/AccountBalanceRounded';
import LocalHospitalRoundedIcon from '@mui/icons-material/LocalHospitalRounded';
import MedicalServicesRoundedIcon from '@mui/icons-material/MedicalServicesRounded';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import { useAuth } from '@/context/AuthContext';
import { landingUrl, PORTALS } from '@/config/navigation';
import { getAuthErrorMessage, MfaRequiredError, type MfaChallenge } from '@/services/auth.service';
import type { PortalKey } from '@/types';
import { AdminMfaPanel } from './AdminMfaPanel';

/** Each workspace in the order people most often use them, with one line on what it is for. */
const WORKSPACES: Array<{ key: PortalKey; icon: typeof StorefrontRoundedIcon; blurb: string }> = [
  { key: 'pharmacy', icon: StorefrontRoundedIcon, blurb: 'Orders, prescriptions, stock and staff' },
  { key: 'facility', icon: LocalHospitalRoundedIcon, blurb: 'Hospitals, clinics, labs and diagnostic centres' },
  { key: 'doctor', icon: MedicalServicesRoundedIcon, blurb: 'Appointments, consultations and your profile' },
  { key: 'admin', icon: AdminPanelSettingsRoundedIcon, blurb: 'Pharmacies, providers, verifications and audit' },
  { key: 'finance', icon: AccountBalanceRoundedIcon, blurb: 'Payments, refunds, settlements and cash on delivery' },
  { key: 'superadmin', icon: ShieldRoundedIcon, blurb: 'Roles, permissions and platform settings' },
];

const LAST_WORKSPACE = 'pharmalink.console.workspace';

function rememberedWorkspace(): PortalKey {
  try {
    const saved = localStorage.getItem(LAST_WORKSPACE) as PortalKey | null;
    if (saved && WORKSPACES.some((w) => w.key === saved)) return saved;
  } catch {
    // Storage blocked: start from the first workspace.
  }
  return WORKSPACES[0].key;
}

/** The administrator MFA step in progress (Work 66). Component memory only. */
interface PendingMfa {
  challenge: MfaChallenge;
  portal: PortalKey;
}

/** Work 190: the brand side of the sign-in screen. */
function BrandPanel() {
  return (
    <Box
      sx={(t) => ({
        position: 'relative',
        overflow: 'hidden',
        color: '#fff',
        px: { xs: 3, md: 7 },
        py: { xs: 4, md: 7 },
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        gap: 4,
        background: `linear-gradient(160deg, ${t.palette.primary.dark} 0%, #003a42 55%, #002429 100%)`,
        // A quiet dot grid, so the panel has texture without competing with the words.
        '&::after': {
          content: '""',
          position: 'absolute',
          inset: 0,
          backgroundImage: `radial-gradient(${alpha('#ffffff', 0.08)} 1px, transparent 1px)`,
          backgroundSize: '22px 22px',
          maskImage: 'linear-gradient(180deg, transparent, #000 40%, #000 70%, transparent)',
          pointerEvents: 'none',
        },
      })}
    >
      <Stack direction="row" spacing={1.5} alignItems="center" sx={{ position: 'relative', zIndex: 1 }}>
        <Box sx={{ width: 40, height: 40, borderRadius: 2, display: 'grid', placeItems: 'center', bgcolor: alpha('#ffffff', 0.14), border: `1px solid ${alpha('#ffffff', 0.25)}` }}>
          <LocalPharmacyRoundedIcon fontSize="small" />
        </Box>
        <Typography sx={{ fontWeight: 700, letterSpacing: 0.2 }}>PharmaLink Ethiopia</Typography>
      </Stack>

      <Box sx={{ position: 'relative', zIndex: 1, maxWidth: 440, display: { xs: 'none', md: 'block' } }}>
        <Typography variant="overline" sx={{ color: alpha('#ffffff', 0.7), letterSpacing: 1.6 }}>
          Operations Console
        </Typography>
        <Typography component="h1" sx={{ fontSize: { md: 38, lg: 44 }, fontWeight: 700, lineHeight: 1.1, letterSpacing: -0.8, mt: 1, textWrap: 'balance' }}>
          One place to run Ethiopia’s medicine and care network.
        </Typography>
        <Stack spacing={1.75} sx={{ mt: 4 }}>
          {[
            'Pharmacies, hospitals, labs and doctors, each in its own workspace',
            'Every account sees only what its role allows',
            'Every decision is recorded in the audit trail',
          ].map((line) => (
            <Stack key={line} direction="row" spacing={1.5} alignItems="flex-start">
              <Box sx={{ mt: 0.9, width: 6, height: 6, borderRadius: '50%', bgcolor: alpha('#ffffff', 0.8), flexShrink: 0 }} />
              <Typography variant="body2" sx={{ color: alpha('#ffffff', 0.85) }}>
                {line}
              </Typography>
            </Stack>
          ))}
        </Stack>
      </Box>

      <Typography variant="caption" sx={{ position: 'relative', zIndex: 1, color: alpha('#ffffff', 0.55), display: { xs: 'none', md: 'block' } }}>
        Addis Ababa · Times are shown in East Africa Time
      </Typography>
    </Box>
  );
}

/**
 * Work 190 (was Work 66's card grid): sign in to the Operations Console. One form — the workspace,
 * then email or phone and password — beside a brand panel. The workspace list is a single-choice
 * group; the last one used is remembered on this device. Administrator MFA (Work 66) continues in
 * the same panel.
 */
export function PortalSelectPage() {
  const { login, authError, clearAuthError } = useAuth();
  const navigate = useNavigate();
  const [workspace, setWorkspace] = useState<PortalKey>(rememberedWorkspace);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [pendingMfa, setPendingMfa] = useState<PendingMfa | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choose = (key: PortalKey) => {
    setWorkspace(key);
    try {
      localStorage.setItem(LAST_WORKSPACE, key);
    } catch {
      // Storage blocked: the choice still applies to this sign-in.
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!identifier.trim() || !password) {
      setError('Enter your email or phone and password to continue.');
      return;
    }
    setBusy(true);
    setPendingMfa(null);
    setError(null);
    clearAuthError();
    try {
      await login({ identifier, password, portal: workspace });
      navigate(landingUrl(workspace));
    } catch (caught) {
      if (caught instanceof MfaRequiredError) {
        // The server decided this account needs administrator MFA; the password is no longer needed.
        setPassword('');
        setPendingMfa({ challenge: caught.challenge, portal: workspace });
      } else {
        setError(getAuthErrorMessage(caught));
      }
    } finally {
      setBusy(false);
    }
  };

  const restart = (message?: string) => {
    setPendingMfa(null);
    setError(message ?? null);
  };

  const visibleError = pendingMfa ? null : (error ?? authError);
  const selected = PORTALS[workspace];

  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(380px, 5fr) minmax(0, 7fr)' }, bgcolor: 'background.default' }}>
      <BrandPanel />

      <Box sx={{ minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', px: { xs: 2, sm: 4 }, py: { xs: 4, md: 6 } }}>
        <Box component="form" noValidate onSubmit={submit} sx={{ width: '100%', maxWidth: 460, minWidth: 0 }}>
          <Typography variant="h5" component="h2" sx={{ fontWeight: 700, letterSpacing: -0.3 }}>
            Sign in
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 3 }}>
            Choose your workspace, then use the account PharmaLink gave you.
          </Typography>

          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, letterSpacing: 0.6, textTransform: 'uppercase' }} id="workspace-label">
            Workspace
          </Typography>
          <Box
            role="radiogroup"
            aria-labelledby="workspace-label"
            sx={(t) => ({ mt: 1, mb: 3, border: `1px solid ${t.palette.divider}`, borderRadius: 2, overflow: 'hidden', bgcolor: 'background.paper' })}
          >
            {WORKSPACES.map(({ key, icon: Icon, blurb }, i) => {
              const portal = PORTALS[key];
              const on = key === workspace;
              return (
                <Box
                  key={key}
                  component="button"
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={busy || pendingMfa !== null}
                  onClick={() => choose(key)}
                  sx={(t) => ({
                    all: 'unset',
                    boxSizing: 'border-box',
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1.5,
                    px: 1.75,
                    py: 1.25,
                    cursor: 'pointer',
                    borderTop: i === 0 ? 'none' : `1px solid ${t.palette.divider}`,
                    boxShadow: on ? `inset 3px 0 0 ${portal.accent}` : 'none',
                    bgcolor: on ? alpha(portal.accent, t.palette.mode === 'dark' ? 0.16 : 0.07) : 'transparent',
                    transition: 'background-color 120ms ease',
                    '&:hover': { bgcolor: on ? alpha(portal.accent, 0.1) : t.palette.action.hover },
                    '&:focus-visible': { outline: `2px solid ${t.palette.primary.main}`, outlineOffset: -2 },
                    '&:disabled': { cursor: 'default', opacity: 0.7 },
                  })}
                >
                  <Box sx={{ width: 34, height: 34, borderRadius: 1.5, display: 'grid', placeItems: 'center', bgcolor: alpha(portal.accent, 0.12), color: portal.accent, flexShrink: 0 }}>
                    <Icon fontSize="small" />
                  </Box>
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600, color: 'text.primary' }}>
                      {portal.title}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.35 }}>
                      {blurb}
                    </Typography>
                  </Box>
                  {on ? <CheckCircleRoundedIcon fontSize="small" sx={{ color: portal.accent, flexShrink: 0 }} /> : <Box sx={{ width: 20, flexShrink: 0 }} />}
                </Box>
              );
            })}
          </Box>

          <Stack spacing={2}>
            <TextField fullWidth label="Email or phone" value={identifier} onChange={(event) => setIdentifier(event.target.value)} autoComplete="username" disabled={pendingMfa !== null} />
            <TextField
              fullWidth
              label="Password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              disabled={pendingMfa !== null}
            />
            {visibleError && <Alert severity="error">{visibleError}</Alert>}
            {pendingMfa ? (
              <AdminMfaPanel
                // A new challenge (e.g. after signing in again) starts the panel afresh.
                key={pendingMfa.challenge.token}
                challenge={pendingMfa.challenge}
                portal={pendingMfa.portal}
                onSignedIn={(user) => navigate(landingUrl(user.portal))}
                onRestart={restart}
              />
            ) : (
              <Button type="submit" variant="contained" size="large" disabled={busy} sx={{ py: 1.3, bgcolor: selected.accent, '&:hover': { bgcolor: alpha(selected.accent, 0.88) } }}>
                {busy ? 'Signing in…' : `Sign in to ${selected.shortTitle}`}
              </Button>
            )}
          </Stack>

          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 3 }}>
            Administrators confirm their sign-in with an authenticator app. Customers and drivers use the PharmaLink apps.
          </Typography>
        </Box>
      </Box>
    </Box>
  );
}
