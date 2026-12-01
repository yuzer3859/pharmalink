import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { describeAuthError } from '../auth/errors'
import { getLanguage, t } from '../auth/strings'
import { Alert } from './auth'

// Work 195: "Continue with Google". Google Identity Services draws its own button and gives us an
// ID token; the backend checks it and answers like a password sign-in. Nothing shows when the
// server has no Google client configured, or when Google's script can't load (offline, blocked).

const GSI_SRC = 'https://accounts.google.com/gsi/client'
let gsiLoading = null

function loadGoogleScript() {
  if (globalThis.google?.accounts?.id) return Promise.resolve(globalThis.google)
  if (!gsiLoading) {
    gsiLoading = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = GSI_SRC
      script.async = true
      script.defer = true
      script.onload = () => (globalThis.google?.accounts?.id ? resolve(globalThis.google) : reject(new Error('gsi')))
      script.onerror = () => {
        gsiLoading = null
        script.remove()
        reject(new Error('gsi'))
      }
      document.head.appendChild(script)
    })
  }
  return gsiLoading
}

export default function GoogleSignIn() {
  const { googleConfig, loginWithGoogle } = useAuth()
  // Asked once per mount: the context's functions change identity whenever the auth state does.
  const askConfig = useRef(googleConfig)
  const slot = useRef(null)
  const [ready, setReady] = useState(false)
  const [failure, setFailure] = useState(null)
  const [working, setWorking] = useState(false)
  // The latest handler, so Google's one-time callback never calls a stale closure.
  const onCredential = useRef(null)
  onCredential.current = async (response) => {
    if (!response?.credential) return
    setFailure(null)
    setWorking(true)
    try {
      // On success <RedirectIfSignedIn> moves the customer on.
      await loginWithGoogle({ idToken: response.credential, preferredLanguage: getLanguage() })
    } catch (error) {
      setFailure(error)
      setWorking(false)
    }
  }

  useEffect(() => {
    let active = true
    askConfig.current()
      .then(async ({ enabled, clientId }) => {
        if (!enabled || !active) return
        const google = await loadGoogleScript()
        if (!active || !slot.current) return
        google.accounts.id.initialize({
          client_id: clientId,
          callback: (response) => onCredential.current?.(response),
          ux_mode: 'popup',
          auto_select: false,
          cancel_on_tap_outside: true,
        })
        const width = Math.min(400, Math.max(200, Math.floor(slot.current.offsetWidth || 320)))
        google.accounts.id.renderButton(slot.current, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'pill',
          logo_alignment: 'center',
          width,
          locale: getLanguage() === 'am' ? 'am' : 'en',
        })
        setReady(true)
      })
      // Google sign-in is optional: e-mail and password still work.
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  return (
    // Laid out (but invisible) before it is ready, so the button can be sized to the card.
    <div className={ready ? 'space-y-4' : 'invisible h-0 overflow-hidden'} aria-busy={working}>
      {failure && (
        <Alert tone="error">
          <p>{describeAuthError(failure)}</p>
        </Alert>
      )}
      <div ref={slot} className="flex min-h-[44px] justify-center" />
      <div className="flex items-center gap-3 text-caption text-subtle" aria-hidden="true">
        <span className="h-px flex-1 bg-border" />
        {t('google.or')}
        <span className="h-px flex-1 bg-border" />
      </div>
    </div>
  )
}
