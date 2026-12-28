const CABLE = /CABLE Input/i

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

  /** Finds the cable and returns the name of its other end. Without it nothing is played, or the phone would come out of the speakers. */
  async connect(): Promise<string | undefined> {
    const devices = await navigator.mediaDevices.enumerateDevices()
    const cable = devices.find(({ kind, label }) => kind === 'audiooutput' && CABLE.test(label))
    this.level.disconnect()
    if (!cable) return undefined
    await (this.context as unknown as { setSinkId(id: string): Promise<void> }).setSinkId(cable.deviceId)
    this.level.connect(this.context.destination)
    // Chrome adds the maker in brackets. Apps list the other end under the same maker.
    return cable.label.replace('Input', 'Output')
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

  /** From 0 to 1. */
  get loudness(): number {
    const samples = new Float32Array(this.level.fftSize)
    this.level.getFloatTimeDomainData(samples)
    const power = samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length
    return Math.min(1, Math.sqrt(power) * 4)
  }
}
