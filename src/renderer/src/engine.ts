import { useSyncExternalStore } from 'react'
import type { ComputerMessage, FromMain, PhoneState, ToMain, Transport } from '../../shared/types'
import { type Framing, Picture } from './picture'
import { type Receiver, StreamReceiver, WebRtcReceiver } from './receivers'
import { Sound } from './sound'

/** How long a phone that dropped out keeps its place. It tries again every 1.5 seconds. */
const RECONNECT_MS = 10_000
const VOICE_MS = 1000 / 30

export interface Phone extends PhoneState {
  name: string
  transport: Transport
  /** The connection was lost and the phone is expected back. */
  lost: boolean
  /** Its camera is on and the first picture is there. */
  picture: boolean
  fits: boolean
}

interface EngineState {
  phone?: Phone
  framing: Framing
  /** What other apps have to choose, once the driver for it is there. */
  microphone?: string
}

const savedFraming = (): Framing => {
  try {
    const { turns, fill } = JSON.parse(localStorage.framing)
    return { turns: Number(turns) % 4 || 0, fill: Boolean(fill) }
  } catch {
    return { turns: 0, fill: false }
  }
}

/** Receives the phone and feeds the camera and the microphone. Lives outside React, which only shows it. */
class Engine {
  readonly picture = new Picture((rgba) => this.toMain({ type: 'picture', rgba }))
  readonly sound = new Sound()
  private state: EngineState = { framing: savedFraming() }
  private readonly listeners = new Set<() => void>()
  private port?: MessagePort
  private receiver?: Receiver
  private giveUp?: number

  constructor() {
    this.picture.framing = this.state.framing
    window.addEventListener('message', ({ data, ports, source }) => {
      if (source !== window || data !== 'media' || !ports[0]) return
      this.port = ports[0]
      this.picture.reset()
      this.port.onmessage = (event: MessageEvent<FromMain>) => this.receive(event.data)
    })
    void this.findCable()
    setInterval(() => this.showVoice(), VOICE_MS)
    navigator.mediaDevices.addEventListener('devicechange', () => void this.findCable())
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  readonly current = (): EngineState => this.state

  /** Asks the phone. It answers with its new state. */
  set(changes: Partial<Pick<PhoneState, 'camera' | 'microphone' | 'facing'>>): void {
    this.toPhone({ type: 'set', ...changes })
  }

  frame(changes: Partial<Framing>): void {
    const framing = { ...this.state.framing, ...changes }
    this.picture.framing = framing
    localStorage.framing = JSON.stringify(framing)
    this.update({ framing })
  }

  private update(changes: Partial<EngineState>): void {
    this.state = { ...this.state, ...changes }
    this.listeners.forEach((listener) => listener())
  }

  private updatePhone(changes: Partial<Phone>): void {
    if (this.state.phone) this.update({ phone: { ...this.state.phone, ...changes } })
  }

  private toMain(message: ToMain): boolean {
    this.port?.postMessage(message)
    return this.port !== undefined
  }

  private readonly toPhone = (message: ComputerMessage): void => void this.toMain({ type: 'message', message })

  private async findCable(): Promise<void> {
    this.update({ microphone: await this.sound.connect() })
  }

  private readonly showFrame = (frame: VideoFrame): void => {
    const { phone } = this.state
    // The last ones can arrive after the phone said that its camera is off.
    if (!phone || !phone.camera || phone.paused) return frame.close()
    this.picture.show(frame)
    if (!phone.picture || phone.fits !== this.picture.fits) {
      this.updatePhone({ picture: true, fits: this.picture.fits })
    }
  }

  /** Takes the place of the picture, here and in other apps. */
  private showVoice(): void {
    const { phone } = this.state
    if (!phone || phone.picture || phone.paused === 'all') return
    const level = phone.lost || !phone.microphone ? 0 : this.sound.loudness
    this.picture.showVoice(level, !phone.microphone)
    if (!phone.paused && !phone.lost) this.toPhone({ type: 'level', level: Math.round(level * 100) / 100 })
  }

  private receive(message: FromMain): void {
    if (message.type === 'written') return this.picture.written()
    if (message.type === 'packet') return this.receiver?.packet(message.data)
    if (message.type === 'phone') return this.join(message.name, message.transport)
    if (message.type === 'left') return this.leave(message.expected)
    if (message.message.type !== 'state') return this.receiver?.message(message.message)
    const { camera, microphone, facing, asking, problem, paused } = message.message
    const picture = Boolean(this.state.phone?.picture && camera && !paused)
    this.updatePhone({ camera, microphone, facing, asking, problem, paused, picture })
    if (paused === 'all') this.picture.showCard('Paused')
  }

  private join(name: string, transport: Transport): void {
    clearTimeout(this.giveUp)
    this.stopReceiving()
    const Kind = transport === 'stream' ? StreamReceiver : WebRtcReceiver
    this.receiver = new Kind(this.showFrame, this.sound, this.toPhone)
    const before = this.state.phone
    const start = { camera: false, microphone: true, facing: 'user', fits: true } as const
    // A phone that comes back carries on where it was.
    this.update({ phone: { ...start, ...(before?.lost && before), name, transport, lost: false, picture: false } })
  }

  private leave(expected: boolean): void {
    this.stopReceiving()
    clearTimeout(this.giveUp)
    const end = (): void => {
      this.update({ phone: undefined })
      this.picture.showCard('')
    }
    if (expected || !this.state.phone) return end()
    this.updatePhone({ lost: true })
    this.giveUp = window.setTimeout(end, RECONNECT_MS)
  }

  private stopReceiving(): void {
    this.receiver?.close()
    this.receiver = undefined
    this.sound.stop()
  }
}

export const engine = new Engine()
export const useEngine = (): EngineState => useSyncExternalStore(engine.subscribe, engine.current)
