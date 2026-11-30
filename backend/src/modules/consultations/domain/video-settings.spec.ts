import { DEFAULT_JITSI_BASE_URL, resolveVideoSettings } from './video-settings';

const reader = (env: Record<string, string>) => (key: string) => env[key];

describe('video settings (Work 191)', () => {
  it('is chat only unless told otherwise', () => {
    expect(resolveVideoSettings(reader({}))).toEqual({ provider: 'none', jitsiBaseUrl: DEFAULT_JITSI_BASE_URL });
  });

  it('takes Jitsi with its server, trimming a trailing slash', () => {
    expect(resolveVideoSettings(reader({ VIDEO_PROVIDER: 'jitsi', JITSI_BASE_URL: 'https://meet.example.org/' }))).toEqual({ provider: 'jitsi', jitsiBaseUrl: 'https://meet.example.org' });
  });

  it('refuses an unknown provider and a server that is not https', () => {
    expect(() => resolveVideoSettings(reader({ VIDEO_PROVIDER: 'zoom' }))).toThrow(/VIDEO_PROVIDER/);
    expect(() => resolveVideoSettings(reader({ VIDEO_PROVIDER: 'jitsi', JITSI_BASE_URL: 'http://meet.example.org' }))).toThrow(/https/);
    expect(() => resolveVideoSettings(reader({ JITSI_BASE_URL: 'not a url' }))).toThrow(/https/);
  });
});
