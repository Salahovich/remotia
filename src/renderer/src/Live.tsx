import { Maximize, Mic, MicOff, Minimize, RotateCw, SwitchCamera, Video, VideoOff } from 'lucide-react'
import { type ReactNode, useEffect, useRef } from 'react'
import type { Run } from './App'
import { engine, type Phone } from './engine'
import type { Framing } from './picture'

interface Props {
  phone: Phone
  framing: Framing
  onAir: string | undefined
  run: Run
  /** Off while a dialog is open. */
  shortcuts: boolean
}

export function Live({ phone, framing, onAir, run, shortcuts }: Props) {
  const { camera, microphone, facing, asking, problem, paused, lost, fits } = phone
  const actions: Record<string, () => void> = {
    m: () => engine.set({ microphone: !microphone }),
    c: () => engine.set({ camera: !camera }),
    ...(camera && {
      f: () => engine.set({ facing: facing === 'user' ? 'environment' : 'user' }),
      r: () => engine.frame({ turns: (framing.turns + 1) % 4 }),
    }),
  }
  const latest = useRef(actions)
  latest.current = actions
  useEffect(() => {
    if (!shortcuts) return
    const press = (event: KeyboardEvent): void => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.repeat) return
      latest.current[event.key.toLowerCase()]?.()
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [shortcuts])

  const message = lost
    ? `Lost ${phone.name}. Waiting for it to come back.`
    : paused === 'all'
      ? 'Paused. Bring the Remotia page back on the phone.'
      : paused
        ? 'The picture is paused. Bring the Remotia page back on the phone.'
        : asking
          ? 'Allow the camera on the phone.'
          : problem && 'The camera did not start. The phone shows why.'
  const live = onAir !== undefined

  return (
    <main className="live">
      <div className="stage-area">
        <div className="stage" data-live={live || undefined} data-lost={lost || undefined}>
          <PictureView />
          {message && (
            <p className="stage-message" role="status">
              {message}
            </p>
          )}
        </div>
      </div>
      <div className="controls">
        <div className="phone">
          <h2>{phone.name}</h2>
          <p className="phone-status" data-live={live || undefined} aria-live="polite">
            {live ? `On air in ${onAir}` : phone.transport === 'stream' ? 'Ready, on cable' : 'Ready, on Wi‑Fi'}
          </p>
        </div>
        <div className="control-group">
          <Control
            label={microphone ? 'Mute' : 'Unmute'}
            shortcut="M"
            icon={microphone ? <Mic /> : <MicOff />}
            off={!microphone}
            disabled={lost}
            onClick={actions.m!}
          >
            {microphone && <Level />}
          </Control>
          <Control
            label={camera ? 'Stop camera' : 'Start camera'}
            shortcut="C"
            icon={camera ? <Video /> : <VideoOff />}
            disabled={lost || asking}
            onClick={actions.c!}
          />
          {camera && (
            <>
              <Control
                label="Flip"
                shortcut="F"
                icon={<SwitchCamera />}
                disabled={lost || asking || paused !== undefined}
                onClick={actions.f!}
              />
              <Control label="Rotate" shortcut="R" icon={<RotateCw />} onClick={actions.r!} />
              {!fits && (
                <Control
                  label={framing.fill ? 'Fit' : 'Fill'}
                  icon={framing.fill ? <Minimize /> : <Maximize />}
                  onClick={() => engine.frame({ fill: !framing.fill })}
                />
              )}
            </>
          )}
        </div>
        <button className="button button-quiet" onClick={() => run(() => window.remotia.disconnect())}>
          Disconnect
        </button>
      </div>
    </main>
  )
}

interface ControlProps {
  label: string
  shortcut?: string
  icon: ReactNode
  /** Something is turned off, which should be hard to miss. */
  off?: boolean
  disabled?: boolean
  onClick: () => void
  children?: ReactNode
}

const Control = ({ label, shortcut, icon, off, disabled, onClick, children }: ControlProps) => (
  <button
    className="control"
    data-off={off || undefined}
    disabled={disabled}
    title={shortcut && `${label} (${shortcut})`}
    onClick={onClick}
  >
    <span className="control-icon">
      {children}
      {icon}
    </span>
    {label}
  </button>
)

/** How loud the microphone is right now, behind its icon. */
function Level() {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const timer = setInterval(() => ref.current?.style.setProperty('--level', String(engine.sound.loudness)), 60)
    return () => clearInterval(timer)
  }, [])
  return <span className="level" ref={ref} />
}

/** The one canvas that other apps see, borrowed while it is on screen. */
function PictureView() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current!.append(engine.picture.canvas)
    return () => engine.picture.canvas.remove()
  }, [])
  return <div className="picture" ref={ref} role="img" aria-label="What other apps see" />
}
