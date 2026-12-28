import { type ReactNode, useEffect, useState } from 'react'
import type { AppState, ThemeChoice } from '../../shared/types'
import type { Open, Run } from './App'
import { Dialog } from './Dialog'

const THEMES: [ThemeChoice, string][] = [
  ['system', 'System'],
  ['light', 'Light'],
  ['dark', 'Dark'],
]

interface Props {
  state: AppState
  microphone: string | undefined
  run: Run
  onOpen: (dialog: Open) => void
  onClose: () => void
}

export function SettingsDialog({ state, microphone, run, onOpen, onClose }: Props) {
  const { settings } = state
  const [startAtLogin, setStartAtLogin] = useState<boolean>()
  const [changed, setChanged] = useState(false)
  useEffect(() => void window.remotia.getStartAtLogin().then(setStartAtLogin), [])

  return (
    <Dialog title="Settings" onClose={onClose}>
      <Setting title="Microphone" text={microphone ?? 'Other apps cannot hear your phone yet.'}>
        {!microphone && (
          <button className="button" onClick={() => onOpen('microphone')}>
            Set up
          </button>
        )}
      </Setting>
      <Switch
        title="Keep running when closed"
        text="Closing the window leaves Remotia beside the clock, so your phone stays connected."
        checked={settings.closeToTray}
        onChange={(closeToTray) => run(() => window.remotia.updateSettings({ closeToTray }))}
      />
      {startAtLogin !== undefined && (
        <Switch
          title="Start with Windows"
          text="Remotia starts beside the clock, without its window."
          checked={startAtLogin}
          onChange={(enabled) => {
            setStartAtLogin(enabled)
            void run(() => window.remotia.setStartAtLogin(enabled))
          }}
        />
      )}
      <Setting title="Appearance">
        <div className="segments" role="radiogroup" aria-label="Appearance">
          {THEMES.map(([value, label]) => (
            <label key={value}>
              <input
                type="radio"
                name="theme"
                checked={settings.theme === value}
                onChange={() => run(() => window.remotia.updateSettings({ theme: value }))}
              />
              {label}
            </label>
          ))}
        </div>
      </Setting>
      <Setting
        title="Connection code"
        text={
          changed
            ? 'Changed. Phones have to scan the new code.'
            : 'Anyone on your network who has scanned it can connect. A new code locks them all out.'
        }
      >
        <button
          className="button"
          disabled={changed}
          onClick={() =>
            run(async () => {
              await window.remotia.changeCode()
              setChanged(true)
            })
          }
        >
          Change code
        </button>
      </Setting>
    </Dialog>
  )
}

const Setting = (props: { title: string; text?: string; children: ReactNode }) => (
  <div className="setting">
    <div>
      <h3>{props.title}</h3>
      {props.text && <p>{props.text}</p>}
    </div>
    {props.children}
  </div>
)

const Switch = (props: { title: string; text: string; checked: boolean; onChange: (checked: boolean) => void }) => (
  <label className="setting">
    <div>
      <h3>{props.title}</h3>
      <p>{props.text}</p>
    </div>
    <input
      type="checkbox"
      role="switch"
      className="switch"
      checked={props.checked}
      onChange={(event) => props.onChange(event.target.checked)}
    />
  </label>
)
