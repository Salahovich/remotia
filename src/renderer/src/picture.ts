import { Voice } from '../../phone/voice.js'
import { PICTURE } from '../../shared/types'

const { width, height } = PICTURE

export interface Framing {
  /** Quarter turns clockwise, for phones that lie sideways with their rotation locked. */
  turns: number
  /** Cuts off the edges instead of leaving black bars. */
  fill: boolean
}

/**
 * Draws what the phone sends onto a canvas of the size that other apps get, and
 * hands every picture on. The canvas on screen is exactly what they see.
 */
export class Picture {
  readonly canvas = document.createElement('canvas')
  framing: Framing = { turns: 0, fill: false }
  /** Whether the phone's picture, turned as asked, has the shape other apps get. */
  fits = true
  private readonly context: CanvasRenderingContext2D
  private pending = 0
  private lastSent = 0
  private framed = false
  private voice?: Voice
  private muted = false

  /** `deliver` returns false when nobody is there to take the picture. */
  constructor(private readonly deliver: (rgba: Uint8Array) => boolean) {
    this.canvas.width = width
    this.canvas.height = height
    this.context = this.canvas.getContext('2d', { alpha: false, willReadFrequently: true })!
    this.showCard('')
    // Without new pictures other apps would think that the camera has stopped.
    setInterval(() => {
      if (performance.now() - this.lastSent > 400) this.send()
    }, 200)
  }

  /** Closes the frame. */
  show(frame: VideoFrame): void {
    const { context } = this
    const { turns, fill } = this.framing
    const sideways = turns % 2 === 1
    const w = sideways ? frame.displayHeight : frame.displayWidth
    const h = sideways ? frame.displayWidth : frame.displayHeight
    this.voice = undefined
    this.fits = Math.abs(w / h - width / height) < 0.02
    const scale = (fill ? Math.max : Math.min)(width / w, height / h)
    if (!this.framed || !this.fits) {
      context.fillStyle = '#000'
      context.fillRect(0, 0, width, height)
      this.framed = true
    }
    context.setTransform(scale, 0, 0, scale, width / 2, height / 2)
    context.rotate((turns * Math.PI) / 2)
    context.drawImage(frame, -frame.displayWidth / 2, -frame.displayHeight / 2, frame.displayWidth, frame.displayHeight)
    context.resetTransform()
    frame.close()
    this.send()
  }

  /** Moves with the voice while the camera is off. Expects about 30 levels a second. */
  showVoice(level: number, muted: boolean): void {
    const started = this.voice !== undefined
    const voice = (this.voice ??= new Voice())
    const still = voice.silent && level < 0.01
    voice.add(level)
    // Nothing would change, and other apps get the last picture again anyway.
    if (started && still && muted === this.muted) return
    this.muted = muted
    this.framed = false
    const { context } = this
    context.fillStyle = '#2e2e2e'
    context.fillRect(0, 0, width, height)
    voice.draw(context, width, height, muted ? '#6e6e6e' : '#dcdcdc')
    if (muted) this.write('Muted', height / 2 + 72)
    this.send()
  }

  /** Shown when nothing arrives. People in a call see this, so it says little. */
  showCard(text: string): void {
    const { context } = this
    this.voice = undefined
    this.framed = false
    context.fillStyle = '#2e2e2e'
    context.fillRect(0, 0, width, height)
    const y = height / 2 - (text ? 30 : 0)
    context.fillStyle = '#6e6e6e'
    context.beginPath()
    context.roundRect(width / 2 - 46, y - 28, 92, 56, 16)
    context.fill()
    context.fillStyle = '#2e2e2e'
    context.beginPath()
    context.arc(width / 2 - 14, y, 18, 0, 2 * Math.PI)
    context.fill()
    context.fillStyle = '#6e6e6e'
    context.beginPath()
    context.arc(width / 2 - 14, y, 8, 0, 2 * Math.PI)
    context.fill()
    this.write(text, height / 2 + 48)
    this.send()
  }

  private write(text: string, y: number): void {
    const { context } = this
    context.fillStyle = '#a8a8a8'
    context.font = "500 26px 'DM Sans Variable', system-ui"
    context.textAlign = 'center'
    context.fillText(text, width / 2, y)
  }

  /** The camera took one, see send(). */
  written(): void {
    this.pending = Math.max(0, this.pending - 1)
  }

  /** Whatever was on its way to the camera got lost. */
  reset(): void {
    this.pending = 0
  }

  private send(): void {
    // The camera is behind: skip this one rather than build up a delay.
    if (this.pending >= 2) return
    const { data } = this.context.getImageData(0, 0, width, height)
    if (!this.deliver(new Uint8Array(data.buffer))) return
    this.pending++
    this.lastSent = performance.now()
  }
}
