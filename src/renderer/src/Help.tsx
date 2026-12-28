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
    await window.remotia.installCable().catch((reason: Error) => setError(reason.message))
    setInstalling(false)
  }
  const speakers = (
    <p className="muted">
      Windows may switch your speakers to CABLE Input. If you hear nothing afterwards, choose your own speakers again in
      the sound settings.
    </p>
  )

  if (microphone) {
    return (
      <Dialog title="Microphone" onClose={onClose}>
        <p className="done">
          <Check size={17} aria-hidden /> Ready. In your call app, choose {microphone}.
        </p>
        {speakers}
      </Dialog>
    )
  }
  if (installed) {
    return (
      <Dialog title="Restart to finish" onClose={onClose}>
        <p>VB‑CABLE is installed. Restart the computer, then open Remotia again.</p>
        <p className="muted">
          Already restarted? Open the Windows sound settings and check that CABLE Input is turned on.
        </p>
      </Dialog>
    )
  }
  return (
    <Dialog title="Set up microphone" onClose={onClose}>
      <p>Windows needs a small driver to pass your phone's sound to other apps. Remotia includes one, VB‑CABLE.</p>
      <ol>
        <li>Press Install and let Windows make the change.</li>
        <li>In the VB‑CABLE window, press Install Driver.</li>
        <li>Restart the computer.</li>
      </ol>
      {speakers}
      <p className="muted">
        VB‑CABLE is made by VB‑Audio and is donationware. All participations are welcome at{' '}
        <button className="text-button" onClick={() => run(() => window.remotia.openLink('cable'))}>
          www.vb-cable.com
        </button>
        .
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <button className="button button-primary" disabled={installing} onClick={install}>
          {installing ? 'Waiting for VB‑CABLE' : 'Install'}
        </button>
      </div>
    </Dialog>
  )
}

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
