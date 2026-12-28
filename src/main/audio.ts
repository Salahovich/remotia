import koffi from 'koffi'
import type { SoundDevice } from '../shared/types'

interface Device extends SoundDevice {
  plays: boolean
  /** Windows uses it for everything that does not ask for another. */
  isDefault: boolean
}

interface Defaults {
  speakers?: string
  microphone?: string
}

/** Until the first restart Windows calls the playing end "Speakers", so only the maker's name is reliable. */
const CABLE = /VB-Audio Virtual Cable/i
const MAX_CHARACTERS = 32_768

/** The computer's sound devices. The work happens in native/audio. */
export class WindowsAudio {
  private readonly list: (text: Uint16Array, size: number) => number
  private readonly setDefault: (id: string) => boolean
  private readonly listenerOf: (id: string) => number

  constructor(path: string) {
    const library = koffi.load(path)
    this.list = library.func('int audioDevices(_Out_ uint16_t *text, int size)') as never
    this.setDefault = library.func('bool audioSetDefault(const char16_t *id)') as never
    this.listenerOf = library.func('uint32_t audioListener(const char16_t *id)') as never
  }

  /** The process that is recording from the cable, if any. */
  get listener(): number | undefined {
    const cable = this.devices().find(({ plays, name }) => !plays && CABLE.test(name))
    return (cable && this.listenerOf(cable.id)) || undefined
  }

  get defaults(): Defaults {
    const own = (plays: boolean) => this.devices().find((device) => device.plays === plays && device.isDefault && !CABLE.test(device.name))?.id
    return { speakers: own(true), microphone: own(false) }
  }

  /** When Windows plays everything into the cable, the speakers it could use instead. */
  silentSpeakers(lastUsed: string | undefined): SoundDevice[] | undefined {
    const playing = this.devices().filter(({ plays }) => plays)
    if (!playing.some(({ isDefault, name }) => isDefault && CABLE.test(name))) return undefined
    const others = playing
      .filter(({ name }) => !CABLE.test(name))
      .sort((a, b) => Number(b.id === lastUsed) - Number(a.id === lastUsed))
      .map(({ id, name }) => ({ id, name }))
    return others.length > 0 ? others : undefined
  }

  /** Puts back what Windows gave to the cable. Without a choice to go back to, the cable stays. */
  restore(before: Defaults): void {
    const now = this.defaults
    if (!now.speakers && before.speakers) this.setDefault(before.speakers)
    if (!now.microphone && before.microphone) this.setDefault(before.microphone)
  }

  useSpeakers(id: string): boolean {
    return this.devices().some((device) => device.plays && device.id === id) && this.setDefault(id)
  }

  private devices(): Device[] {
    const text = new Uint16Array(MAX_CHARACTERS)
    const length = Math.max(0, this.list(text, text.length))
    return Buffer.from(text.buffer, 0, length * 2)
      .toString('utf16le')
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [flow, isDefault, id = '', name = ''] = line.split('\t')
        return { plays: flow === 'play', isDefault: isDefault === '1', id, name }
      })
  }
}
