/** Plays decoded sound with a short, steady delay. */
class Player extends AudioWorkletProcessor {
  constructor() {
    super()
    this.samples = new Float32Array(sampleRate)
    this.read = 0
    this.write = 0
    this.playing = false
    this.port.onmessage = ({ data }) => {
      for (const sample of data) this.samples[this.write++ % this.samples.length] = sample
    }
  }

  process(_inputs, [output]) {
    const waiting = this.write - this.read
    const size = output[0].length
    // Start with 30 ms in hand, so that small hiccups are not heard.
    if (!this.playing && waiting >= sampleRate * 0.03) this.playing = true
    if (waiting < size) this.playing = false
    if (!this.playing) return true
    // Too far behind after a pause: skip ahead instead of staying late.
    if (waiting > sampleRate * 0.12) this.read = this.write - Math.round(sampleRate * 0.04)
    for (let i = 0; i < size; i++) {
      const sample = this.samples[this.read++ % this.samples.length]
      for (const channel of output) channel[i] = sample
    }
    return true
  }
}

registerProcessor('player', Player)
