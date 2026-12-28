import { Settings as SettingsIcon } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { AppState } from '../../shared/types'
import { Choose } from './Choose'
import { Connect } from './Connect'
import { CableHelp, MicrophoneHelp, WarningHelp } from './Help'
import { Live } from './Live'
import { Logo } from './Logo'
import { SettingsDialog } from './SettingsDialog'
import { type Phone, useEngine } from './engine'

export type Run = (action: () => Promise<unknown>) => Promise<void>
export type Open = 'settings' | 'microphone' | 'cable' | 'warning'

/** The phone to show. Coming and going, the outline of the phone turns into the picture and back. */
function useShownPhone(phone: Phone | undefined): Phone | undefined {
  const ready = phone && (phone.started || phone.lost || phone.paused || !phone.camera) ? phone : undefined
  const last = useRef(ready)
  if (ready) last.current = ready
  const [shown, setShown] = useState(false)
  const wanted = ready !== undefined
  useEffect(() => {
    if (wanted === shown) return
    const change = document.startViewTransition(() => flushSync(() => setShown(wanted)))
    // Skipped while the window is hidden, which is fine.
    change.ready.catch(() => {})
  }, [wanted, shown])
  return shown ? last.current : undefined
}

export function App() {
  const [state, setState] = useState<AppState>()
  const [open, setOpen] = useState<Open>()
  const [error, setError] = useState<string>()
  const { phone, framing, cable } = useEngine()
  const { microphone, takesSpeakers } = cable
  const shown = useShownPhone(phone)

  useEffect(() => {
    void window.remotia.getState().then(setState)
    window.remotia.onState(setState)
  }, [])

  const run = useCallback<Run>(async (action) => {
    setError(undefined)
    try {
      await action()
    } catch (reason) {
      setError((reason as Error).message)
    }
  }, [])

  if (!state) return null
  const close = (): void => setOpen(undefined)
  const { usedBy } = state.camera

  return (
    <div className="app">
      <header className="titlebar">
        <Logo live={usedBy !== undefined && shown !== undefined} />
        <h1>Remotia</h1>
        <button className="icon-button" aria-label="Settings" title="Settings" onClick={() => setOpen('settings')}>
          <SettingsIcon size={17} />
        </button>
      </header>
      {(error ?? state.camera.error) && (
        <p className="error" role="alert">
          {error ?? state.camera.error}
        </p>
      )}
      {takesSpeakers && (
        <div className="notice app-notice" role="status">
          <p>Windows now plays all sound into VB‑CABLE, so your speakers are silent. Choose your own speakers again.</p>
          <button className="button" onClick={() => run(() => window.remotia.openLink('sound'))}>
            Sound settings
          </button>
        </div>
      )}
      {shown ? (
        <Live phone={shown} framing={framing} usedBy={usedBy} run={run} shortcuts={open === undefined} />
      ) : (
        <Connect state={state} starting={phone?.name} run={run} onOpen={setOpen} />
      )}
      <Choose microphone={microphone} installed={state.cableInstalled} onSetUp={() => setOpen('microphone')} />

      {open === 'settings' && (
        <SettingsDialog state={state} microphone={microphone} run={run} onOpen={setOpen} onClose={close} />
      )}
      {open === 'microphone' && (
        <MicrophoneHelp microphone={microphone} installed={state.cableInstalled} run={run} onClose={close} />
      )}
      {open === 'cable' && <CableHelp available={state.usb.available} run={run} onClose={close} />}
      {open === 'warning' && <WarningHelp network={state.networks[0]} onClose={close} />}
    </div>
  )
}
