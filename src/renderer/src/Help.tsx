import { Check } from 'lucide-react'
import { useState } from 'react'
import type { Network } from '../../shared/types'
import type { Run } from './App'
import { Dialog } from './Dialog'
import { QrCode } from './QrCode'

interface MicrophoneProps {
  /** The name to choose in other apps, once Windows shows it. */
  microphone: string | undefined
  installed: boolean
  run: Run
  onClose: () => void
}

export function MicrophoneHelp({ microphone, installed, run, onClose }: MicrophoneProps) {
  const [installing, setInstalling] = useState(false)
  const [error, setError] = useState<string>()
  const install = async (): Promise<void> => {
    setInstalling(true)
    setError(undefined)
    try {
      await window.remotia.installCable()
      // The microphone usually shows up within a second, and then this says so.
      await new Promise((resolve) => setTimeout(resolve, 10_000))
    } catch (reason) {
      setError((reason as Error).message)
    }
    setInstalling(false)
  }

  if (microphone) {
    return (
      <Dialog title="Microphone" onClose={onClose}>
        <p className="done">
          <Check size={17} aria-hidden /> Ready. In your call app, choose {microphone}.
        </p>
        <VbAudio run={run} />
      </Dialog>
    )
  }
  if (installed && !installing) {
    return (
      <Dialog title="Restart to finish" onClose={onClose}>
        <p>VB‑CABLE is installed, but Windows does not show it yet. Restart the computer, then open Remotia again.</p>
        <p className="muted">Already restarted? Check in the Windows sound settings that CABLE Input is turned on.</p>
      </Dialog>
    )
  }
  return (
    <Dialog title="Set up microphone" onClose={onClose}>
      <p>
        Windows needs a small driver to pass your phone's sound to other apps. Remotia includes one, VB‑CABLE. Installing
        it takes a few seconds, and Windows asks you to approve it.
      </p>
      <VbAudio run={run} />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <button className="button button-primary" disabled={installing} onClick={install}>
          {installing ? 'Installing VB‑CABLE' : 'Install VB‑CABLE'}
        </button>
      </div>
    </Dialog>
  )
}

/** VB-Audio asks for this in return for including VB-CABLE. */
const VbAudio = ({ run }: { run: Run }) => (
  <p className="muted">
    VB‑CABLE is made by VB‑Audio and is a donationware. All participations are welcome at{' '}
    <button className="text-button" onClick={() => run(() => window.remotia.openLink('cable'))}>
      www.vb-cable.com
    </button>
    .
  </p>
)

export function CableHelp(props: { available: boolean; run: Run; onClose: () => void }) {
  return (
    <Dialog title="Set up the cable" onClose={props.onClose}>
      <p>You only do this once for each phone.</p>
      <ol>
        <li>In the phone's settings, open About phone and tap Build number seven times.</li>
        <li>Go back, find Developer options and turn on USB debugging.</li>
        <li>Plug the phone into this computer and tap Allow on it.</li>
      </ol>
      {!props.available && (
        <div className="notice">
          <p>
            This computer also needs adb, Google's tool for Android phones. Unpack the download into
            AppData\Local\Android\Sdk in your user folder, then restart Remotia.
          </p>
          <button className="button" onClick={() => props.run(() => window.remotia.openLink('adb'))}>
            Get adb
          </button>
        </div>
      )}
      <p className="muted">
        USB debugging gives a trusted computer full access to the phone. Turn it off when you no longer use the cable.
      </p>
    </Dialog>
  )
}

export function WarningHelp({ network, onClose }: { network: Network | undefined; onClose: () => void }) {
  return (
    <Dialog title="Why the phone warns you" onClose={onClose}>
      <p>
        The page comes from this computer, not from a website, so your phone has no one to ask whether it is genuine.
        The connection is still encrypted. Only continue on a network you trust.
      </p>
      {network && (
        <>
          <p>To stop the warning, scan this and install the certificate for this computer.</p>
          <div className="certificate">
            <QrCode text={network.certificateUrl} label="Code to install the certificate" />
            <div>
              <h3>Compare before you trust it</h3>
              <p className="muted">The phone shows this SHA‑256 fingerprint. If it differs, do not install it.</p>
              <code>{network.fingerprint.replaceAll(':', ' ')}</code>
            </div>
          </div>
        </>
      )}
    </Dialog>
  )
}
