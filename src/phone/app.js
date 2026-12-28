const PACKET = { videoKey: 0, videoDelta: 1, audio: 2 }
const HEADER_BYTES = 9
/** More than this waiting to be sent means the connection cannot keep up. */
const MAX_WAITING_BYTES = 200_000

const byId = (id) => document.getElementById(id)
const preview = byId('preview')
const key = location.hash.slice(1)
// USB arrives through adb as localhost. It carries TCP only, which WebRTC cannot use.
const transport =
  new URLSearchParams(location.search).get('transport') ?? (location.hostname === 'localhost' ? 'stream' : 'webrtc')

const state = { camera: true, microphone: true, facing: 'user', paused: document.hidden }
let media
let socket
let sender
let computer = ''
let watchedBy

const send = (message) => {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
}

/** Shows what is true now, here and on the computer. */
function update() {
  const connected = sender !== undefined
  document.body.classList.toggle('live', connected && watchedBy !== undefined)
  byId('status').textContent = !connected
    ? 'Looking for your computer'
    : watchedBy
      ? `On air in ${watchedBy}`
      : `Connected to ${computer}`
  showSwitch('microphone', state.microphone, 'Mute', 'Unmute')
  showSwitch('camera', state.camera, 'Hide', 'Show')
  preview.classList.toggle('mirrored', state.facing === 'user')
  preview.classList.toggle('off', !state.camera)
  byId('hint').hidden = preview.videoWidth >= preview.videoHeight
  send({ type: 'state', ...state })
}

function showSwitch(id, on, turnOff, turnOn) {
  byId(id).classList.toggle('off', !on)
  byId(id).querySelector('span').textContent = on ? turnOff : turnOn
}

/** Nothing is sent any more, so the camera goes off too. */
function stop(reason, advice, button) {
  closeMedia()
  preview.srcObject = null
  document.body.classList.remove('live')
  byId('reason').textContent = reason
  byId('advice').textContent = advice
  byId('again').textContent = button ?? ''
  byId('again').hidden = !button
  byId('stopped').hidden = false
  document.querySelector('nav').hidden = document.querySelector('header').hidden = true
}

const closeMedia = () => media?.getTracks().forEach((track) => track.stop())

async function openMedia() {
  // Many phones cannot run two cameras at once.
  closeMedia()
  media = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: state.facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  })
  const [video] = media.getVideoTracks()
  video.contentHint = 'motion'
  // A phone may have only one of the two.
  state.facing = video.getSettings().facingMode ?? state.facing
  applySwitches()
  preview.srcObject = media
}

function applySwitches() {
  media.getVideoTracks()[0].enabled = state.camera
  media.getAudioTracks()[0].enabled = state.microphone
}

let switching = false

/** Asked for here or on the computer. */
async function change({ camera = state.camera, microphone = state.microphone, facing = state.facing }) {
  if (switching) return
  const before = state.facing
  Object.assign(state, { camera, microphone, facing })
  applySwitches()
  if (facing !== before) {
    switching = true
    try {
      await openMedia().catch(() => {
        state.facing = before
        return openMedia()
      })
      sender?.replaceTracks()
    } catch {
      location.reload()
    }
    switching = false
  }
  update()
}

/** For Wi-Fi. */
class WebRtcSender {
  constructor() {
    this.connection = new RTCPeerConnection()
    this.connection.onicecandidate = ({ candidate }) => candidate && send({ type: 'ice', candidate })
    this.connection.onconnectionstatechange = () => {
      if (this.connection.connectionState === 'failed') socket.close()
    }
    this.senders = media.getTracks().map((track) => this.connection.addTrack(track, media))
    this.start()
  }

  async start() {
    await this.connection.setLocalDescription()
    const video = this.senders.find(({ track }) => track.kind === 'video')
    const parameters = video.getParameters()
    for (const encoding of parameters.encodings) encoding.maxBitrate = 8_000_000
    await video.setParameters(parameters)
    send({ type: 'offer', sdp: this.connection.localDescription.sdp })
  }

  async receive(message) {
    if (message.type === 'answer') await this.connection.setRemoteDescription({ type: 'answer', sdp: message.sdp })
    if (message.type === 'ice') await this.connection.addIceCandidate(message.candidate)
  }

  replaceTracks() {
    for (const sender of this.senders) {
      void sender.replaceTrack(media.getTracks().find(({ kind }) => kind === sender.track.kind))
    }
  }

  close() {
    this.connection.close()
  }
}

/** For USB. */
class StreamSender {
  wantsKey = true
  size = ''

  constructor() {
    this.video = new VideoEncoder({
      output: (chunk) => this.sendChunk(chunk.type === 'key' ? PACKET.videoKey : PACKET.videoDelta, chunk),
      error: () => socket.close(),
    })
    this.audio = new AudioEncoder({
      output: (chunk) => this.sendChunk(PACKET.audio, chunk),
      error: () => socket.close(),
    })
    this.replaceTracks()
  }

  replaceTracks() {
    this.readers?.forEach((reader) => reader.cancel().catch(() => {}))
    this.readers = media.getTracks().map((track) => {
      const reader = new MediaStreamTrackProcessor({ track }).readable.getReader()
      this.read(reader, track.kind === 'video' ? (frame) => this.encodeVideo(frame) : (data) => this.encodeAudio(data))
      return reader
    })
  }

  async read(reader, handle) {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return
      await handle(value)
      value.close()
    }
  }

  async encodeVideo(frame) {
    // Skipping pictures before they are encoded keeps the delay short and breaks nothing.
    if (socket.bufferedAmount > MAX_WAITING_BYTES || this.video.encodeQueueSize > 2) return
    const size = `${frame.displayWidth}x${frame.displayHeight}`
    if (size !== this.size) {
      this.size = size
      await this.configureVideo(frame.displayWidth, frame.displayHeight)
    }
    if (this.video.state !== 'configured') return
    this.video.encode(frame, { keyFrame: this.wantsKey })
    this.wantsKey = false
  }

  async configureVideo(width, height) {
    const common = { width, height, bitrate: 8_000_000, framerate: 30, latencyMode: 'realtime' }
    const choices = [
      { ...common, codec: 'avc1.42E01F', avc: { format: 'annexb' }, hardwareAcceleration: 'prefer-hardware' },
      { ...common, codec: 'avc1.42E01F', avc: { format: 'annexb' } },
      { ...common, codec: 'vp8' },
    ]
    for (const choice of choices) {
      const { supported } = await VideoEncoder.isConfigSupported(choice).catch(() => ({ supported: false }))
      if (!supported) continue
      this.video.configure(choice)
      this.wantsKey = true
      send({ type: 'video-config', codec: choice.codec })
      return
    }
    leave('This browser cannot send video over a cable', 'Open Remotia in Chrome, or scan the code to use Wi-Fi.')
  }

  /** Phones differ in sample rate, and some send stereo even when asked not to. One channel is enough for speech. */
  encodeAudio(data) {
    const { sampleRate, numberOfFrames, timestamp } = data
    if (sampleRate !== this.sampleRate) {
      this.sampleRate = sampleRate
      const opus = { frameDuration: 10_000 }
      this.audio.configure({ codec: 'opus', sampleRate, numberOfChannels: 1, bitrate: 96_000, opus })
    }
    const samples = new Float32Array(numberOfFrames)
    data.copyTo(samples, { planeIndex: 0, format: 'f32-planar' })
    const mono = new AudioData({
      format: 'f32-planar', sampleRate, numberOfFrames, numberOfChannels: 1, timestamp, data: samples,
    })
    this.audio.encode(mono)
    mono.close()
  }

  sendChunk(kind, chunk) {
    if (socket.readyState !== WebSocket.OPEN) return
    const packet = new Uint8Array(HEADER_BYTES + chunk.byteLength)
    packet[0] = kind
    new DataView(packet.buffer).setFloat64(1, chunk.timestamp)
    chunk.copyTo(packet.subarray(HEADER_BYTES))
    socket.send(packet)
  }

  receive(message) {
    if (message.type === 'keyframe') this.wantsKey = true
  }

  close() {
    this.readers.forEach((reader) => reader.cancel().catch(() => {}))
    if (this.video.state !== 'closed') this.video.close()
    if (this.audio.state !== 'closed') this.audio.close()
  }
}

let finished = false

/** Stays away until someone asks to connect again. */
function leave(...message) {
  finished = true
  socket.close()
  stop(...message)
}

function connect() {
  socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/phone`)
  socket.onopen = async () => send({ type: 'hello', key, name: await phoneName(), transport })
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (message.type === 'ready') {
      computer = message.computer
      sender = transport === 'stream' ? new StreamSender() : new WebRtcSender()
      update()
    } else if (message.type === 'set') {
      void change(message)
    } else if (message.type === 'live') {
      watchedBy = message.app
      update()
    } else if (message.type === 'closed') {
      leave('Disconnected', 'The camera and microphone are off.', 'Connect again')
    } else if (message.type === 'replaced') {
      leave('Another phone took over', 'Your computer uses one phone at a time.', 'Use this phone')
    } else if (message.type === 'refused') {
      leave('This code no longer works', 'Scan the code on your computer again.')
    } else {
      sender?.receive(message)
    }
  }
  socket.onclose = () => {
    sender?.close()
    sender = undefined
    watchedBy = undefined
    if (finished) return
    update()
    setTimeout(connect, 1500)
  }
}

/** Chrome tells the model when asked. Others do not. */
async function phoneName() {
  const { model } = (await navigator.userAgentData?.getHighEntropyValues(['model']).catch(() => {})) ?? {}
  const agent = navigator.userAgent
  return model || (/iPhone/.test(agent) ? 'iPhone' : /iPad/.test(agent) ? 'iPad' : /Android/.test(agent) ? 'Android phone' : 'Browser')
}

/** Phones pause the page when the screen turns off, so keep it on. */
const keepAwake = () => navigator.wakeLock?.request('screen').catch(() => {})

byId('microphone').onclick = () => change({ microphone: !state.microphone })
byId('camera').onclick = () => change({ camera: !state.camera })
byId('flip').onclick = () => change({ facing: state.facing === 'user' ? 'environment' : 'user' })
byId('again').onclick = () => location.reload()
preview.onresize = update
document.addEventListener('visibilitychange', async () => {
  state.paused = document.hidden
  if (finished || !media) return
  if (!state.paused) {
    await keepAwake()
    // Another app may have taken the camera in the meantime.
    if (media.getTracks().some((track) => track.readyState === 'ended')) {
      await openMedia().then(() => sender?.replaceTracks(), () => location.reload())
    }
  }
  update()
})

try {
  if (!navigator.mediaDevices) throw new Error('This browser does not allow the camera on this address.')
  byId('status').textContent = 'Allow the camera and microphone'
  await openMedia()
  document.querySelector('nav').hidden = false
  await keepAwake()
  update()
  connect()
} catch (error) {
  if (error.name === 'NotAllowedError') {
    stop(
      'Remotia needs your camera and microphone',
      'Tap the icon beside the address, open Permissions, and allow both.',
      'Try again',
    )
  } else if (error.name === 'NotReadableError') {
    stop('The camera is busy', 'Close the other app that is using it.', 'Try again')
  } else {
    stop('The camera did not start', error.message, 'Try again')
  }
}
