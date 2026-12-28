const PITCH = 20
const BAR = 9

/**
 * The voice as a row of bars, in place of a picture. The newest sound is in the
 * middle and travels out to both sides. Used on the phone and on the computer.
 */
export class Voice {
  /** From 0 to 1, newest first. */
  levels = []

  /** Expects about 30 a second. */
  add(level) {
    // Falls slower than it rises, or the bars would flicker.
    this.levels.unshift(Math.max(level, (this.levels[0] ?? 0) * 0.72))
    this.levels.length = Math.min(this.levels.length, 64)
  }

  get silent() {
    return this.levels.every((level) => level < 0.01)
  }

  /** `size` is how many units wide the picture is meant to look. */
  draw(context, width, height, colour, size = 1280) {
    const unit = width / size
    const count = Math.floor(size / PITCH / 2)
    context.fillStyle = colour
    context.beginPath()
    for (let i = -count; i <= count; i++) {
      const distance = Math.abs(i)
      const calmer = 1 - 0.75 * (distance / count) ** 2
      const tall = BAR * unit + (this.levels[distance] ?? 0) * calmer * height * 0.5
      const x = width / 2 + (i * PITCH - BAR / 2) * unit
      context.roundRect(x, (height - tall) / 2, BAR * unit, tall, (BAR / 2) * unit)
    }
    context.fill()
  }
}
