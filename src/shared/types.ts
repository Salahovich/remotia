/** How a phone sends its picture and sound. */
export type Transport = 'webrtc' | 'stream'
export type Facing = 'user' | 'environment'

/** What a phone is sending. `paused` means its page is not on screen, which stops the camera. */
export interface PhoneState {
  camera: boolean
  microphone: boolean
  facing: Facing
  paused: boolean
}

/** Messages between the phone's page and the computer. */
export type PhoneMessage =
  | { type: 'hello'; key: string; name: string; transport: Transport }
  | { type: 'offer'; sdp: string }
  | { type: 'ice'; candidate: RTCIceCandidateInit }
  | { type: 'video-config'; codec: string }
  | ({ type: 'state' } & PhoneState)

export type ComputerMessage =
  | { type: 'ready'; computer: string }
  | { type: 'refused' }
  /** Another phone took over. */
  | { type: 'replaced' }
  /** Someone pressed Disconnect on the computer. */
  | { type: 'closed' }
  | { type: 'answer'; sdp: string }
  | { type: 'ice'; candidate: RTCIceCandidateInit }
  | { type: 'keyframe' }
  | ({ type: 'set' } & Partial<Pick<PhoneState, 'camera' | 'microphone' | 'facing'>>)
  /** Which app is watching, if any. */
  | { type: 'live'; app?: string }

/**
 * First byte of a binary message in 'stream' transport. The time in
 * microseconds follows as a 64-bit float, then the encoded data.
 */
export const PACKET = { videoKey: 0, videoDelta: 1, audio: 2 } as const
export const PACKET_HEADER_BYTES = 9

/** What travels between the main process and the window on the media port. */
export type FromMain =
  | { type: 'phone'; name: string; transport: Transport }
  /** `expected` when someone chose to disconnect, rather than the connection being lost. */
  | { type: 'left'; expected: boolean }
  | { type: 'message'; message: PhoneMessage }
  | { type: 'packet'; data: Uint8Array }
  /** The camera took the last picture and can have another. */
  | { type: 'written' }
export type ToMain =
  | { type: 'message'; message: ComputerMessage }
  | { type: 'picture'; rgba: Uint8Array }

export interface UsbPhone {
  serial: string
  model: string
  /** 'ready' means the page was opened on it. */
  state: 'opening' | 'ready' | 'unauthorized' | 'failed'
}

/** A network a phone could be on. */
export interface Network {
  address: string
  url: string
  certificateUrl: string
  fingerprint: string
}

export type ThemeChoice = 'system' | 'light' | 'dark'

export interface Settings {
  theme: ThemeChoice
  closeToTray: boolean
}

export interface AppState {
  networks: Network[]
  usb: { available: boolean; phones: UsbPhone[] }
  /** `usedBy` is the name of the app that is watching. */
  camera: { error?: string; usedBy?: string }
  firewallBlocks: boolean
  /** The driver behind the microphone. Its devices normally show up right away. */
  cableInstalled: boolean
  settings: Settings
}

/** Pages the app may open in the browser. */
export const LINKS = {
  cable: 'https://www.vb-cable.com',
  adb: 'https://developer.android.com/tools/releases/platform-tools',
  sound: 'ms-settings:sound',
} as const

export interface RemotiaApi {
  getState(): Promise<AppState>
  onState(listener: (state: AppState) => void): void
  openOnPhone(serial: string): Promise<void>
  disconnect(): Promise<void>
  /** Makes the old code useless, so phones have to scan again. */
  changeCode(): Promise<void>
  allowThroughFirewall(): Promise<void>
  installCable(): Promise<void>
  updateSettings(changes: Partial<Settings>): Promise<void>
  /** Undefined when this copy cannot do it. */
  getStartAtLogin(): Promise<boolean | undefined>
  setStartAtLogin(enabled: boolean): Promise<void>
  openLink(link: keyof typeof LINKS): Promise<void>
}

export const PICTURE = { width: 1280, height: 720, framesPerSecond: 30 } as const
