import { type ComputerMessage, PACKET, PACKET_HEADER_BYTES, type PhoneMessage } from '../../shared/types'
import type { Sound } from './sound'

export interface Receiver {
  message(message: PhoneMessage): void
  packet(data: Uint8Array): void
  close(): void
}

type Send = (message: ComputerMessage) => void
/** Has to close the frame. */
type Show = (frame: VideoFrame) => void

/** For Wi-Fi: WebRTC copes with lost packets and adapts its quality. */
export class WebRtcReceiver implements Receiver {
  readonly connection = new RTCPeerConnection()

  constructor(
    show: Show,
    sound: Sound,
    private readonly send: Send,
  ) {
    this.connection.onicecandidate = ({ candidate }) => {
      if (candidate) send({ type: 'ice', candidate: candidate.toJSON() })
    }
    this.connection.ontrack = ({ track, receiver, streams }) => {
      // Live matters more than perfectly smooth.
      receiver.jitterBufferTarget = 0
      if (track.kind === 'audio') sound.playStream(streams[0] ?? new MediaStream([track]))
      else void showTrack(track, show)
    }
  }

  async message(message: PhoneMessage): Promise<void> {
    if (message.type === 'ice') await this.connection.addIceCandidate(message.candidate)
    if (message.type !== 'offer') return
    await this.connection.setRemoteDescription({ type: 'offer', sdp: message.sdp })
    await this.connection.setLocalDescription()
    this.send({ type: 'answer', sdp: this.connection.localDescription!.sdp })
  }

  packet(): void {}

  close(): void {
    this.connection.close()
  }
}

async function showTrack(track: MediaStreamTrack, show: Show): Promise<void> {
  const frames = new MediaStreamTrackProcessor({ track }).readable.getReader()
  for (;;) {
    const { done, value } = await frames.read()
    if (done) return
    show(value)
  }
}

/** For USB: adb only forwards TCP, which WebRTC between browsers cannot use. */
export class StreamReceiver implements Receiver {
  private video: VideoDecoder
  private config?: VideoDecoderConfig
  private readonly audio: AudioDecoder
  private needsKey = true

  constructor(
    private readonly show: Show,
    sound: Sound,
    private readonly send: Send,
  ) {
    this.video = this.createDecoder()
    this.audio = new AudioDecoder({
      output: (data) => {
        const samples = new Float32Array(data.numberOfFrames)
        data.copyTo(samples, { planeIndex: 0, format: 'f32-planar' })
        data.close()
        sound.playSamples(samples)
      },
      error: (error) => console.error('Sound could not be decoded', error),
    })
    this.audio.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: 1 })
  }

  message(message: PhoneMessage): void {
    if (message.type !== 'video-config') return
    this.config = { codec: message.codec, optimizeForLatency: true }
    this.startVideo()
  }

  packet(packet: Uint8Array): void {
    const kind = packet[0]
    const timestamp = new DataView(packet.buffer, packet.byteOffset).getFloat64(1)
    const data = packet.subarray(PACKET_HEADER_BYTES)
    if (kind === PACKET.audio) return this.audio.decode(new EncodedAudioChunk({ type: 'key', timestamp, data }))
    if (this.video.state !== 'configured') return
    const key = kind === PACKET.videoKey
    if (this.needsKey && !key) return
    this.needsKey = false
    this.video.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp, data }))
  }

  close(): void {
    if (this.video.state !== 'closed') this.video.close()
    if (this.audio.state !== 'closed') this.audio.close()
  }

  private startVideo(): void {
    this.video.configure(this.config!)
    this.needsKey = true
  }

  /** An error closes a decoder for good, so carry on with a new one. */
  private createDecoder(): VideoDecoder {
    const error = (error: DOMException): void => {
      console.error('The picture could not be decoded', error)
      this.video = this.createDecoder()
      this.startVideo()
      this.send({ type: 'keyframe' })
    }
    return new VideoDecoder({ output: this.show, error })
  }
}
