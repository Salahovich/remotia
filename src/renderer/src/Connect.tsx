import { useState } from 'react'
import type { AppState } from '../../shared/types'
import type { Open, Run } from './App'
import { QrCode } from './QrCode'

interface Props {
  state: AppState
  run: Run
  onOpen: (dialog: Open) => void
}

export function Connect({ state, run, onOpen }: Props) {
  const [address, setAddress] = useState<string>()
  const network = state.networks.find((entry) => entry.address === address) ?? state.networks[0]
  const plugged = state.usb.phones.find((phone) => phone.state === 'ready' || phone.state === 'opening')

  return (
    <main className="connect">
      <div className="handset" data-connecting={plugged !== undefined || undefined}>
        <div className="handset-screen">
          {network ? (
            <QrCode text={network.url} label="Code to scan with your phone" />
          ) : (
            <p>Connect this computer to your Wi‑Fi to get a code.</p>
          )}
        </div>
      </div>

      <div className="connect-text">
        {plugged ? (
          <section>
            <h2>Look at your phone</h2>
            <p>Remotia opened on {plugged.model}. Allow the microphone there.</p>
            <button className="button" onClick={() => run(() => window.remotia.openOnPhone(plugged.id))}>
              Open it again
            </button>
          </section>
        ) : (
          <section>
            <h2>Scan with your phone</h2>
            <FirewallNotice blocks={state.firewallBlocks} run={run} />
            <ol>
              <li>Connect the phone to the same Wi‑Fi as this computer.</li>
              <li>Point its camera at the code and open the link.</li>
              <li>
                The first time, the phone warns about the page. Tap Advanced, then Proceed.{' '}
                <button className="text-button" onClick={() => onOpen('warning')}>
                  Why?
                </button>
              </li>
            </ol>
            {state.networks.length > 1 && (
              <label className="network">
                Page does not open? Try another network
                <select value={network?.address} onChange={(event) => setAddress(event.target.value)}>
                  {state.networks.map((entry) => (
                    <option key={entry.address}>{entry.address}</option>
                  ))}
                </select>
              </label>
            )}
          </section>
        )}
        {!plugged && <Cable state={state} run={run} onOpen={onOpen} />}
      </div>
    </main>
  )
}

function Cable({ state, run, onOpen }: Pick<Props, 'state' | 'run' | 'onOpen'>) {
  const [phone] = state.usb.phones
  if (phone?.state === 'unauthorized') {
    return (
      <section>
        <h3>Your phone is asking about USB debugging</h3>
        <p>Unlock {phone.model} and tap Allow.</p>
      </section>
    )
  }
  if (phone) {
    return (
      <section>
        <h3>Remotia did not open on {phone.model}</h3>
        <p>Unlock the phone, then try again.</p>
        <button className="button" onClick={() => run(() => window.remotia.openOnPhone(phone.id))}>
          Open on phone
        </button>
      </section>
    )
  }
  if (state.usb.stuck) {
    return (
      <section>
        <h3>Your phone does not answer over the cable</h3>
        <p>Plug it into another port of the computer itself, or try another cable. Some cables only charge.</p>
      </section>
    )
  }
  return (
    <section>
      <h3>Or plug in an Android phone</h3>
      <p>
        A cable gives the steadiest sound and picture, and Remotia opens on the phone by itself.{' '}
        <button className="text-button" onClick={() => onOpen('cable')}>
          Set up the cable
        </button>
      </p>
    </section>
  )
}

function FirewallNotice({ blocks, run }: { blocks: boolean; run: Run }) {
  const [asking, setAsking] = useState(false)
  if (!blocks) return null
  const allow = async (): Promise<void> => {
    setAsking(true)
    await run(() => window.remotia.allowThroughFirewall())
    setAsking(false)
  }
  return (
    <div className="notice" role="status">
      <p>Windows Firewall is keeping phones out. Windows will ask before changing this.</p>
      <button className="button button-primary" disabled={asking} onClick={allow}>
        {asking ? 'Waiting for Windows' : 'Let phones in'}
      </button>
    </div>
  )
}
