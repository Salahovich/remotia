import { Settings as SettingsIcon } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { AppState, SoundDevice } from '../../shared/types'
import { Choose } from './Choose'
import { Connect } from './Connect'
import { CableHelp, MicrophoneHelp, WarningHelp } from './Help'
import { Live } from './Live'
import { Logo } from './Logo'
import { SettingsDialog } from './SettingsDialog'
import { type Phone, useEngine } from './engine'

export type Run = (action: () => Promise<unknown>) => Promise<void>
export type Open = 'settings' | 'microphone' | 'cable' | 'warning'

/** The phone to show. Coming and going, the outline of the phone turns into the wide stage and back. */
function useShownPhone(phone: Phone | undefined): Phone | undefined {
  const last = useRef(phone)
  if (phone) last.current = phone
  const [shown, setShown] = useState(false)
  const wanted = phone !== undefined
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
  const { phone, framing, microphone } = useEngine()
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
  const { onAir, cameraError, silentSpeakers } = state

  return (
    <div className="app">
      <header className="titlebar">
        <Logo live={onAir !== undefined && shown !== undefined} />
        <h1>Remotia</h1>
        <button className="icon-button" aria-label="Settings" title="Settings" onClick={() => setOpen('settings')}>
          <SettingsIcon size={17} />
        </button>
      </header>
      {(error ?? cameraError) && (
        <p className="error" role="alert">
          {error ?? cameraError}
        </p>
      )}
      {silentSpeakers && <SilentNotice speakers={silentSpeakers} run={run} />}
      {shown && !microphone && (
        <div className="notice app-notice" role="status">
          <p>Remotia hears {shown.name}, but other apps cannot yet.</p>
          <button className="button button-primary" onClick={() => setOpen('microphone')}>
            Set up microphone
          </button>
        </div>
      )}
      {shown ? (
        <Live phone={shown} framing={framing} onAir={onAir} run={run} shortcuts={open === undefined} />
      ) : (
        <Connect state={state} run={run} onOpen={setOpen} />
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

/** Windows plays everything into the cable, which is easy to do by accident and hard to find. */
function SilentNotice({ speakers, run }: { speakers: SoundDevice[]; run: Run }) {
  const [chosen, setChosen] = useState<string>()
  const id = speakers.some((device) => device.id === chosen) ? chosen : speakers[0]?.id
  return (
    <div className="notice app-notice" role="status">
      <p>You hear nothing now, because Windows plays all sound into VB‑CABLE.</p>
      {id && (
        <>
          <select aria-label="Speakers" value={id} onChange={(event) => setChosen(event.target.value)}>
            {speakers.map((device) => (
              <option key={device.id} value={device.id}>
                {device.name}
              </option>
            ))}
          </select>
          <button className="button button-primary" onClick={() => run(() => window.remotia.useSpeakers(id))}>
            Play sound there
          </button>
        </>
      )}
    </div>
  )
}
