/** Until the first restart Windows calls the playing end "Speakers", so only the maker's name is reliable. */
const CABLE = /VB-Audio Virtual Cable/i
const SIXTEEN_CHANNELS = /16 ?ch/i

/** In decibels, from what counts as silence to a loud voice. */
const QUIET = -60
const LOUD = -12

/** Plays the phone's microphone into the virtual cable, whose other end is a microphone for other apps. */
export class Sound {
  private readonly context = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 })
  private readonly level = this.context.createAnalyser()
  private readonly player: Promise<AudioWorkletNode>
  private source?: MediaStreamAudioSourceNode
  /** WebRTC sound stays silent in an AudioContext unless an element plays it as well. */
  private readonly element = new Audio()

  constructor() {
    this.element.muted = true
    this.player = this.context.audioWorklet.addModule('./player.js').then(() => {
      const node = new AudioWorkletNode(this.context, 'player', { numberOfInputs: 0, outputChannelCount: [2] })
      node.connect(this.level)
      return node
    })
  }

  /**
   * Finds the cable, and returns the microphone other apps have to choose. Without
   * it nothing is played, or the phone would come out of the speakers.
   */
  async connect(): Promise<string | undefined> {
    const devices = await navigator.mediaDevices.enumerateDevices()
    const isCable = ({ label }: MediaDeviceInfo) => CABLE.test(label) && !SIXTEEN_CHANNELS.test(label)
    // Chrome lists the devices Windows uses by default a second time, under these ids.
    const find = (kind: MediaDeviceKind) =>
      devices.find((device) => device.kind === kind && !['default', 'communications'].includes(device.deviceId) && isCable(device))
    const input = find('audiooutput')
    const output = find('audioinput')
    this.level.disconnect()
    if (!input || !output) return undefined
    await (this.context as unknown as { setSinkId(id: string): Promise<void> }).setSinkId(input.deviceId)
    this.level.connect(this.context.destination)
    return output.label
  }

  playStream(stream: MediaStream): void {
    this.source?.disconnect()
    this.element.srcObject = stream
    void this.element.play()
    this.source = this.context.createMediaStreamSource(stream)
    this.source.connect(this.level)
  }

  playSamples(samples: Float32Array): void {
    void this.player.then((node) => node.port.postMessage(samples, [samples.buffer]))
  }

  stop(): void {
    this.source?.disconnect()
    this.source = undefined
    this.element.srcObject = null
  }

  /** From 0 to 1, the way ears would judge it. */
  get loudness(): number {
    const samples = new Float32Array(this.level.fftSize)
    this.level.getFloatTimeDomainData(samples)
    const power = samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length
    const decibels = 10 * Math.log10(power)
    return Math.min(1, Math.max(0, (decibels - QUIET) / (LOUD - QUIET)))
  }
}
