import { Mic, Video } from 'lucide-react'

interface Props {
  microphone: string | undefined
  /** The driver is there, but Windows does not show the microphone yet. */
  installed: boolean
  onSetUp: () => void
}

/** The two names to look for in other apps. */
export function Choose({ microphone, installed, onSetUp }: Props) {
  return (
    <footer className="choose">
      <p>In Zoom, Teams or OBS, choose</p>
      <ul>
        <li>
          <Video size={16} aria-label="Camera" /> Remotia Camera
        </li>
        <li>
          <Mic size={16} aria-label="Microphone" />
          {microphone ?? (
            <button className="text-button" onClick={onSetUp}>
              {installed ? 'Restart to finish microphone' : 'Set up microphone'}
            </button>
          )}
        </li>
      </ul>
    </footer>
  )
}
