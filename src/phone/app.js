import { Voice } from './voice.js'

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

const state = {
  camera: false,
  microphone: true,
  facing: localStorage.facing ?? 'user',
  /** The phone is asking whether the camera may be used. */
  asking: false,
  /** Why the camera did not start. */
  problem: undefined,
  /** The page is not on screen. That stops the camera, and on some phones the microphone as well. */
  paused: undefined,
}
let microphone
let camera
let socket
let sender
let computer = ''
let onAirIn
let voice = new Voice()

const send = (message) => {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
}

/** Shows what is true now, here and on the computer. */
function update() {
  const connected = sender !== undefined
  state.paused = !document.hidden ? undefined : microphone.muted ? 'all' : state.camera ? 'camera' : undefined
  document.body.classList.toggle('live', connected && onAirIn !== undefined)
  byId('status').textContent = !connected
    ? 'Looking for your computer'
    : onAirIn
      ? `On air in ${onAirIn}`
      : `Connected to ${computer}`
  showSwitch('microphone', state.microphone, 'Mute', 'Unmute')
  showSwitch('camera', state.camera, 'Stop camera', 'Start camera')
  byId('camera').disabled = state.asking
  byId('flip').hidden = preview.hidden = !state.camera
  preview.classList.toggle('mirrored', state.facing === 'user')
  const upright = state.camera && preview.videoWidth < preview.videoHeight
  const hint = state.problem ?? (upright ? 'Turn the phone sideways to fill the picture.' : '')
  byId('hint').textContent = hint
  byId('hint').hidden = !hint
  drawVoice()
  send({ type: 'state', ...state })
}

function showSwitch(id, on, turnOff, turnOn) {
  byId(id).classList.toggle('off', !on)
  byId(id).querySelector('span').textContent = on ? turnOff : turnOn
}

/** What the computer hears, so moving bars mean that the sound arrives there. */
function drawVoice() {
  const canvas = byId('voice')
  canvas.hidden = state.camera
  if (state.camera) return
  const sharpness = Math.min(devicePixelRatio, 2)
  canvas.width = canvas.clientWidth * sharpness
  canvas.height = canvas.clientHeight * sharpness
  const colour = state.microphone ? '#dcdcdc' : '#6e6e6e'
  // Small screens get fewer bars, so that they stay as thick.
  voice.draw(canvas.getContext('2d'), canvas.width, canvas.height, colour, canvas.clientWidth * 1.6)
}

/** Nothing is sent any more, so everything goes off. */
function stop(reason, advice, button) {
  microphone?.stop()
  closeCamera()
  document.body.classList.remove('live')
  byId('reason').textContent = reason
  byId('advice').textContent = advice
  byId('again').textContent = button ?? ''
  byId('again').hidden = !button
  byId('stopped').hidden = false
  byId('voice').hidden = preview.hidden = true
  document.querySelector('nav').hidden = document.querySelector('header').hidden = true
}

async function openMicrophone() {
  const media = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  })
  microphone = media.getAudioTracks()[0]
  microphone.enabled = state.microphone
  microphone.onmute = microphone.onunmute = update
}

async function openCamera() {
  // Many phones cannot run two cameras at once.
  closeCamera()
  const media = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: state.facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
  })
  camera = media.getVideoTracks()[0]
  camera.contentHint = 'motion'
  // A phone may have only one of the two.
  state.facing = camera.getSettings().facingMode ?? state.facing
  preview.srcObject = media
  // It was hidden until now, and a hidden video does not start by itself.
  void preview.play().catch(() => {})
}

/** Really off, so the phone's own camera light goes out too. */
function closeCamera() {
  camera?.stop()
  camera = undefined
  preview.srcObject = null
}

/** Asked for here or on the computer. */
async function change({ microphone: speak = state.microphone, camera: film = state.camera, facing = state.facing }) {
  state.microphone = microphone.enabled = speak
  if (!state.asking && (film !== state.camera || facing !== state.facing)) await changeCamera(film, facing)
  update()
}

async function changeCamera(on, facing) {
  const before = state.facing
  state.problem = undefined
  state.facing = facing
  if (on) {
    state.asking = true
    update()
    try {
      await openCamera().catch((error) => {
        if (facing === before) throw error
        state.facing = before
        return openCamera()
      })
    } catch (error) {
      on = false
      state.problem =
        error.name === 'NotAllowedError'
          ? 'The camera is blocked. Tap the icon beside the address, then allow it.'
          : error.name === 'NotReadableError'
            ? 'Another app on the phone is using the camera.'
            : 'The camera did not start.'
    }
    state.asking = false
  }
  if (!on) closeCamera()
  // It may have been left while the phone was asking.
  if (finished) return closeCamera()
  state.camera = on
  localStorage.camera = on ? 'on' : 'off'
  localStorage.facing = state.facing
  sender?.setCamera(camera)
}

/** For Wi-Fi. */
class WebRtcSender {
  constructor() {
    this.connection = new RTCPeerConnection()
    this.connection.onicecandidate = ({ candidate }) => candidate && send({ type: 'ice', candidate })
    this.connection.onconnectionstatechange = () => {
      if (this.connection.connectionState === 'failed') socket.close()
    }
    // The same stream for both keeps them in time with each other.
    const options = { direction: 'sendonly', streams: [new MediaStream()] }
    this.connection.addTransceiver(microphone, options)
    this.video = this.connection.addTransceiver('video', { ...options, sendEncodings: [{ maxBitrate: 8_000_000 }] })
    this.start()
  }

  async start() {
    this.setCamera(camera)
    await this.connection.setLocalDescription()
    send({ type: 'offer', sdp: this.connection.localDescription.sdp })
  }

  async receive(message) {
    if (message.type === 'answer') await this.connection.setRemoteDescription({ type: 'answer', sdp: message.sdp })
    if (message.type === 'ice') await this.connection.addIceCandidate(message.candidate)
  }

  setCamera(track) {
    void this.video.sender.replaceTrack(track ?? null)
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
    this.microphone = this.read(microphone, (data) => this.encodeAudio(data))
    this.setCamera(camera)
  }

  setCamera(track) {
    this.camera?.cancel().catch(() => {})
    this.camera = track && this.read(track, (frame) => this.encodeVideo(frame))
    this.wantsKey = true
  }

  read(track, handle) {
    const reader = new MediaStreamTrackProcessor({ track }).readable.getReader()
    void this.pass(reader, handle)
    return reader
  }

  async pass(reader, handle) {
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
    for (const reader of [this.microphone, this.camera]) reader?.cancel().catch(() => {})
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
    } else if (message.type === 'level') {
      voice.add(message.level)
      drawVoice()
    } else if (message.type === 'live') {
      onAirIn = message.app
      update()
    } else if (message.type === 'closed') {
      leave('Disconnected', 'The microphone and camera are off.', 'Connect again')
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
    onAirIn = undefined
    voice = new Voice()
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
window.onresize = drawVoice
document.addEventListener('visibilitychange', async () => {
  if (finished || !microphone) return
  if (!document.hidden) {
    await keepAwake()
    // Another app may have taken them in the meantime.
    if (microphone.readyState === 'ended') return location.reload()
    if (camera?.readyState === 'ended') await changeCamera(true, state.facing)
  }
  update()
})

try {
  if (!navigator.mediaDevices) throw new Error('This browser does not allow the microphone on this address.')
  byId('status').textContent = 'Allow the microphone'
  await openMicrophone()
  document.querySelector('nav').hidden = false
  await keepAwake()
  update()
  connect()
  // The way it was left the last time.
  if (localStorage.camera === 'on') void change({ camera: true })
} catch (error) {
  if (error.name === 'NotAllowedError') {
    stop(
      'Remotia needs your microphone',
      'Tap the icon beside the address, open Permissions, and allow the microphone.',
      'Try again',
    )
  } else if (error.name === 'NotReadableError') {
    stop('The microphone is busy', 'Close the other app that is using it.', 'Try again')
  } else {
    stop('The microphone did not start', error.message, 'Try again')
  }
}
