/** Work 191: how consultations offer video. */
export interface VideoSettings {
  /** `none`: chat only. `jitsi`: each consultation gets its own Jitsi Meet room. */
  provider: 'none' | 'jitsi';
  /** The Jitsi Meet server, e.g. https://meet.jit.si (no trailing slash). */
  jitsiBaseUrl: string;
}

export const VIDEO_SETTINGS = Symbol('VIDEO_SETTINGS');
export const DEFAULT_JITSI_BASE_URL = 'https://meet.jit.si';

type Read = (key: string) => unknown;
const str = (read: Read, key: string) => {
  const v = read(key);
  return typeof v === 'string' ? v.trim() : '';
};

/**
 * `VIDEO_PROVIDER` (`none` by default, or `jitsi`) and `JITSI_BASE_URL` (an https address,
 * https://meet.jit.si by default). Checked at start-up, so a wrong value fails fast.
 */
export function resolveVideoSettings(read: Read): VideoSettings {
  const provider = str(read, 'VIDEO_PROVIDER') || 'none';
  if (provider !== 'none' && provider !== 'jitsi') throw new Error('VIDEO_PROVIDER must be "none" or "jitsi".');
  const base = (str(read, 'JITSI_BASE_URL') || DEFAULT_JITSI_BASE_URL).replace(/\/+$/, '');
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    throw new Error('JITSI_BASE_URL must be an https address.');
  }
  if (url.protocol !== 'https:') throw new Error('JITSI_BASE_URL must be an https address.');
  return { provider, jitsiBaseUrl: base };
}
