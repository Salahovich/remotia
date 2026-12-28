// Takes every picture the promo film uses: the real app and phone page with made-up devices, and the type.
// Usage: electron promo/capture.cjs <output folder> [--video <sound of the film>.wav]   (after npm run build)
// Without --video it writes the pictures. With it, and with ffmpeg, it writes what moves: the voice, and what the cameras see.
const { app, BrowserWindow, nativeTheme } = require('electron')
const { spawn } = require('node:child_process')
const { once } = require('node:events')
const { cpSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { pathToFileURL } = require('node:url')

const root = join(__dirname, '..')
const out = resolve(process.argv[2])
const sound = process.argv[process.argv.indexOf('--video') + 1]
const video = process.argv.includes('--video')
mkdirSync(out, { recursive: true })
app.setPath('userData', join(out, video ? 'profile-video' : 'profile'))
app.disableHardwareAcceleration()

const COMPUTER = 'Studio PC'
const PHONE = 'Pixel 9'
/** Made up, in the range of addresses kept for examples. */
const CODE = 'https://192.0.2.10:53542/#example-key-for-the-film'

const font = pathToFileURL(join(root, 'node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2'))
const asModule = (...path) => `data:text/javascript;base64,${readFileSync(join(...path)).toString('base64')}`
const drawing = asModule(__dirname, 'picture.js')
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
let watchdog
const alive = (step) => {
  clearTimeout(watchdog)
  watchdog = setTimeout(() => { console.error(`Stuck after ${step}`); app.exit(1) }, 15000)
}

/** What both films share, and what each has for itself. `places` are named points and boxes. */
const films = { both: { sprites: [], places: [] }, wide: { sprites: [], places: [] }, tall: { sprites: [], places: [] } }

async function open(width, height, scale, preload) {
  const window = new BrowserWindow({
    width, height, show: false, transparent: true, frame: false,
    webPreferences: {
      offscreen: true, contextIsolation: false, sandbox: false, webSecurity: false, backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required', ...(preload && { preload }),
    },
  })
  // Nothing in here may be heard, whatever the computer plays through.
  window.webContents.setAudioMuted(true)
  await window.loadURL('about:blank')
  const { debugger: cdp } = window.webContents
  cdp.attach()
  await cdp.sendCommand('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } })
  const resize = (w, h, s = scale) => cdp.sendCommand('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: s, mobile: false })
  await resize(width, height)
  window.webContents.on('console-message', ({ level, message }) => level === 'error' && console.error('page:', message))
  const run = (code) => window.webContents.executeJavaScript(code)
  const css = (text) => run(`document.head.insertAdjacentHTML('beforeend', ${JSON.stringify(`<style>${text}</style>`)}); 1`)
  const box = (selector) => run(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.x, r.y, r.width, r.height] })()`)
  const save = async (name, clip) => {
    const { data } = await cdp.sendCommand('Page.captureScreenshot', { format: 'png', ...(clip && { clip: { ...clip, scale: 1 } }) })
    writeFileSync(join(out, `${name}.png`), Buffer.from(data, 'base64'))
    alive(name)
  }
  /** Saves one element, and remembers where it was. With \`pad\` there is room for what sticks out. */
  const shoot = async (name, selector, { film = 'both', pad = 0, only = true } = {}) => {
    if (only) await run(`document.querySelectorAll('.only').forEach((e) => e.classList.remove('only')); document.querySelector(${JSON.stringify(selector)}).classList.add('only'); 1`)
    await run('document.fonts.ready.then(() => new Promise((done) => setTimeout(done, 90)))')
    const [x, y, w, h] = await box(selector)
    const clip = { x: Math.floor(x) - pad, y: Math.floor(y) - pad, width: Math.ceil(w) + 2 * pad, height: Math.ceil(h) + 2 * pad }
    await save(name, clip)
    films[film].sprites.push({ name, x: clip.x, y: clip.y, w: clip.width, h: clip.height })
  }
  const place = async (name, selector, film = 'both') => films[film].places.push([name, await box(selector)])
  return { window, run, css, box, shoot, save, place, resize }
}

/** Hides everything but the element that is being saved, and what is behind it. */
const alone = `
  :root, body, .app, #root { background: transparent !important }
  * { visibility: hidden } .only, .only * { visibility: visible }
  *, *::before, *::after { transition: none !important; animation: none !important; outline: none !important }`

// The app

async function captureApp() {
  // A copy, so that a build in the meantime changes nothing.
  cpSync(join(root, 'out/renderer'), join(out, 'app'), { recursive: true })
  const preload = join(out, 'preload.cjs')
  writeFileSync(preload, `
    const state = {
      networks: [{ address: '192.0.2.10', url: ${JSON.stringify(CODE)}, certificateUrl: 'https://192.0.2.10', fingerprint: 'AA:BB' }],
      usb: { available: true, phones: [] }, firewallBlocks: false, cableInstalled: true, settings: { theme: 'dark', closeToTray: true },
    }
    let listener
    window.remotia = new Proxy({ getState: async () => state, onState: (next) => { listener = next }, getStartAtLogin: async () => false },
      { get: (target, key) => target[key] ?? (async () => undefined) })
    window.watch = (onAir) => listener({ ...state, onAir })
    navigator.mediaDevices.enumerateDevices = async () => [
      { kind: 'audiooutput', label: 'CABLE Input (VB-Audio Virtual Cable)', deviceId: 'in' },
      { kind: 'audioinput', label: 'CABLE Output (VB-Audio Virtual Cable)', deviceId: 'out' },
    ]
    AudioContext.prototype.setSinkId = async () => {}
    // No sound is played: this is how loud the app finds the phone.
    window.loudness = 0
    AnalyserNode.prototype.getFloatTimeDomainData = (samples) => samples.fill(loudness / 4)
    // The phone: the same messages and pictures as over a cable.
    const { port1, port2 } = new MessageChannel()
    port2.start()
    window.fromPhone = (message) => port2.postMessage(message)
    const phone = { camera: false, microphone: true, facing: 'user' }
    window.phoneState = (changes) => fromPhone({ type: 'message', message: { type: 'state', ...Object.assign(phone, changes) } })
    window.join = (transport) => fromPhone({ type: 'phone', name: '${PHONE}', transport })
    window.connect = () => window.postMessage('media', '*', [port1])
    window.film = async () => {
      phoneState({ camera: true })
      const { front } = await import('${drawing}')
      const canvas = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 })
      front(canvas.getContext('2d'), 2.2, {})
      fromPhone({ type: 'message', message: { type: 'video-config', codec: 'vp8' } })
      const encoder = new VideoEncoder({ error: console.error, output: (chunk) => {
        const packet = new Uint8Array(9 + chunk.byteLength)
        new DataView(packet.buffer).setFloat64(1, chunk.timestamp)
        chunk.copyTo(packet.subarray(9))
        fromPhone({ type: 'packet', data: packet })
      } })
      encoder.configure({ codec: 'vp8', width: 1280, height: 720, bitrate: 8e6 })
      for (let i = 0; i < 4; i++) encoder.encode(new VideoFrame(canvas, { timestamp: i * 33333 }), { keyFrame: i === 0 })
      await encoder.flush()
    }`)
  nativeTheme.themeSource = 'dark'
  const { window, run, css, shoot, save, place } = await open(820, 612, 2.5, preload)
  await window.loadFile(join(out, 'app/index.html'))
  await sleep(700)
  await save('check-connect')
  const buttons = ['M18 24.5h10', 'M18.5 19.5h9v9h-9z', 'M18.5 19.5l9 9m0-9l-9 9'].map((d) => `<svg viewBox="0 0 46 48" width="46" height="48"><path d="${d}" fill="none" stroke="#f2f2f2"/></svg>`).join('')
  // Windows draws these over the page.
  const overlay = `document.querySelector('.titlebar').insertAdjacentHTML('beforeend', '<div style="position:absolute;right:0;top:0;display:flex">${buttons}</div>'); 1`
  await run(`document.querySelector('.titlebar').style.position = 'relative'; ${overlay}`)
  await place('HANDSET', '.handset')
  await css(alone)
  // White up to the last pixel, so that no edge shows on the white outline
  await css('.qr { box-shadow: 0 0 0 4px #fff !important }')
  await shoot('qr', '.handset .qr')

  await run('connect(); 1')
  await sleep(100)
  await run(`join('stream'); phoneState({}); 1`)
  await sleep(900)
  const control = (n) => `.control-group .control:nth-child(${n}) .control-icon`
  await place('WINDOW', '.app')
  await place('PICTURE', '.stage')
  await place('CAMERA', control(2))
  await shoot('title', '.titlebar')
  await shoot('status_cable', '.phone')
  for (let i = 0; i < 5; i++) {
    await run(`loudness = ${[0.06, 0.24, 0.42, 0.6, 0.78][i]}; 1`)
    await sleep(120)
    await shoot(`mic${i}`, '.control')
  }
  await css('.control-group.only .control:first-child, .control-group.only .control:first-child * { visibility: hidden }')
  await shoot('controls_voice', '.control-group')
  await shoot('disconnect', '.controls > .button')
  await shoot('choose', '.choose')
  await run(`watch('Zoom'); 1`)
  await shoot('title_live', '.titlebar')
  await shoot('status_live', '.phone')
  // The whole window as it is, to compare the film with
  const whole = async (name) => {
    await css('* { visibility: visible !important } :root, body { background: #242424 !important }')
    await sleep(150)
    await save(name)
    await css(alone.replaceAll('visible', 'visible !important').replace('hidden', 'hidden !important'))
    await css('.control-group.only .control:first-child, .control-group.only .control:first-child * { visibility: hidden !important }')
  }
  for (let i = 0; i < 40; i++) { await run(`loudness = ${Math.abs(Math.sin(i * 0.5) * Math.sin(i * 0.17))}; 1`); await sleep(34) }
  await whole('check-voice')
  await run('film().then(() => 1)')
  await sleep(500)
  await place('FLIP', control(3))
  await shoot('controls', '.control-group')
  await whole('check-live')
  await run(`phoneState({ microphone: false }); 1`)
  await sleep(100)
  await shoot('mic_off', '.control')
  await run(`watch(undefined); join('webrtc'); phoneState({ camera: false, microphone: true }); 1`)
  await sleep(300)
  await shoot('status_wifi', '.phone')
  window.destroy()
}

// The page on the phone

async function capturePhone() {
  const preload = join(out, 'preload-phone.cjs')
  writeFileSync(preload, `
    // The page remembers whether its camera was on.
    localStorage.clear()
    navigator.mediaDevices.getUserMedia = async ({ video }) => {
      if (!video) return new AudioContext().createMediaStreamDestination().stream
      const canvas = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 })
      const c = canvas.getContext('2d')
      setInterval(() => { c.fillStyle = c.fillStyle === '#808080' ? '#818181' : '#808080'; c.fillRect(0, 0, 1280, 720) }, 40)
      return canvas.captureStream(25)
    }
    navigator.wakeLock.request = async () => {}
    window.WebSocket = class {
      static OPEN = 1
      readyState = 1
      constructor() { window.socket = this; setTimeout(() => this.onopen(), 20) }
      tell(message) { this.onmessage({ data: JSON.stringify(message) }) }
      send(data) { if (JSON.parse(data).type === 'hello') this.tell({ type: 'ready', computer: '${COMPUTER}' }) }
      close() {}
    }`)
  const page = readFileSync(join(root, 'src/phone/index.html'), 'utf8')
    .replace('<link rel="stylesheet" href="/style.css" />', () => `<style>${readFileSync(join(root, 'src/phone/style.css'), 'utf8')}</style>`)
    .replace('<script src="/app.js" type="module"></script>', '')
    .replace('</body>', () => `<script type="module">${readFileSync(join(root, 'src/phone/app.js'), 'utf8').replace('./voice.js', asModule(root, 'src/phone/voice.js'))}</script></body>`)
  writeFileSync(join(out, 'phone.html'), page)
  const { window, run, css, shoot, resize, save, place } = await open(340, 708, 2, preload)
  await window.loadFile(join(out, 'phone.html'))
  for (let i = 0; i < 40 && !(await run('!!window.socket')); i++) await sleep(50)
  await run(`for (let i = 0; i < 60; i++) socket.tell({ type: 'level', level: Math.abs(Math.sin(i * 0.5) * Math.sin(i * 0.17)) }); 1`)
  await sleep(200)
  await save('check-phone')
  // The film puts its moving picture where the page has its own.
  await css('html, body { background: transparent !important } #preview, #voice { visibility: hidden !important } *, *::before { transition: none !important; outline: none !important }')
  await shoot('phone_up', 'body', { only: false })
  await resize(600, 288, 2.5)
  await run(`document.querySelector('#camera').click(); 1`)
  await sleep(500)
  await shoot('phone_side', 'body', { only: false })
  await place('MUTE', '#microphone svg')
  await run(`socket.tell({ type: 'live', app: 'Zoom' }); 1`)
  await shoot('phone_live', 'body', { only: false })
  await run(`document.querySelector('#microphone').click(); 1`)
  await shoot('phone_live_muted', 'body', { only: false })
  await run(`socket.tell({ type: 'live' }); 1`)
  await shoot('phone_side_muted', 'body', { only: false })
  window.destroy()
}

// The type, and the few things that are not part of Remotia: a call, a laptop, a phone, a cable

const dark = '#1d1d1d', light = '#f2f2f2'
/** Words, colour, size when wide, size when tall, and the words when tall if they break elsewhere. */
const lines = {
  bad: ['Bad microphone,<br>bad camera.', dark, 54, 58],
  good: ['The good ones are<br>in your pocket.', dark, 50, 54],
  scan: ['Scan the code.', light, 50, 56],
  nothing: ['Nothing to install<br>on the phone.', light, 48, 54],
  hears: ['Your computer hears you.', light, 58, 56, 'Your computer<br>hears you.'],
  choose_it: ['Choose it in your call app.', light, 50, 40],
  red: ['Red means<br>an app is<br>listening.', light, 50, 54, 'Red means an app<br>is listening.'],
  adds: ['One click<br>adds the<br>camera.', light, 50, 56, 'One click adds<br>the camera.'],
  either: ['Mute or flip<br>from either side.', light, 36, 54],
  cable_line: ['Or plug in<br>a cable.', light, 42, 56, 'Or plug in a cable.'],
}

async function captureThings() {
  const { window, run, css, shoot, place } = await open(1200, 5200, 2)
  const type = (film, tall) => Object.entries(lines).map(([id, [text, color, wide, narrow, other]]) =>
    `<p id="${film}-${id}" style="color:${color};text-align:${tall ? 'center' : 'left'};font-size:${tall ? narrow : wide}px">${(tall && other) || text}</p>`).join('')
  const end = (film, tall) => `
    <p id="${film}-name" style="color:#f2f2f2;font-size:${tall ? 100 : 96}px">Remotia</p>
    <p id="${film}-tag" style="color:#f2f2f2;font-size:${tall ? 35 : 38}px;font-weight:560;letter-spacing:-.025em;line-height:1.25;text-align:center">Your phone is the microphone.<br>And the camera.</p>
    <p id="${film}-url" style="color:#f2f2f2;font-size:${tall ? 31 : 27}px;font-weight:500;letter-spacing:-.01em">salahovich.github.io/remotia</p>
    <p id="${film}-free" style="color:#ababab;font-size:${tall ? 27 : 22}px;font-weight:450;letter-spacing:-.005em">Free and open source, for Windows</p>`
  const microphone = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#595959" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19v3M19 10v2a7 7 0 0 1-14 0v-2"/><rect x="9" y="2" width="6" height="13" rx="3"/></svg>'
  const tick = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#1d1d1d" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>'
  const field = (id, name) => `<div id="${id}" class="field">${microphone}<b>${name}</b><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#595959" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></div>`
  const menu = (id, over) => `<div id="${id}" class="menu"><div><b>Laptop microphone</b>${tick}</div><div${over ? ' class="over"' : ''}><b>CABLE Output</b></div></div>`
  writeFileSync(join(out, 'things.html'), `<!doctype html><meta charset="utf-8"><style>
    @font-face { font-family: DM; src: url('${font}'); font-weight: 100 1000 }
    body { margin: 20px; font: 15px/1.5 DM; color: #1d1d1d } * { box-sizing: border-box }
    p { width: max-content; margin: 0 0 8px; padding: 2px 6px 10px; line-height: 1.08; font-weight: 650; letter-spacing: -.035em }
    svg { display: block; flex: none } b { font-weight: 550; flex: 1 }
    #call { width: 400px; height: 330px; border-radius: 14px; background: #fafafa; padding: 0 16px; margin: 0 0 20px }
    #call h1 { margin: 0; font-size: 16px; font-weight: 650; letter-spacing: -.02em; line-height: 46px }
    #call-picture { width: 368px; height: 207px; border-radius: 10px; background: #ddd }
    .field { width: 368px; height: 44px; display: flex; align-items: center; gap: 10px; padding: 0 14px; border: 1px solid #cfcfcf; border-radius: 10px; background: #fff; margin-bottom: 20px }
    .menu { width: 368px; padding: 6px; border-radius: 12px; background: #fff; border: 1px solid #cfcfcf; margin-bottom: 20px }
    .menu div { height: 44px; display: flex; align-items: center; padding: 0 12px; border-radius: 8px } .menu .over { background: #e4e4e4 }
    </style>
    ${type('wide', false)}${end('wide', false)}${type('tall', true)}${end('tall', true)}
    <div id="call"><h1>Zoom</h1><div id="call-picture"></div></div>
    ${field('field_old', 'Laptop microphone')}${field('field_new', 'CABLE Output')}${menu('menu', false)}${menu('menu_over', true)}
    <svg id="laptop" width="600" height="350" viewBox="0 0 600 350"><rect x="52" y="0" width="496" height="306" rx="18" fill="#2e2e2e"/><rect id="laptop-screen" x="66" y="20" width="468" height="263.250" fill="#111"/>
      <circle cx="300" cy="10.500" r="4" fill="#111"/><circle cx="300" cy="10.500" r="1.600" fill="#6b6b6b"/><path d="M0 306h600v10a22 22 0 0 1-22 22H22a22 22 0 0 1-22-22z" fill="#b4b4b4"/><path d="M0 306h600v6H0z" fill="#cdcdcd"/><path d="M250 306h100a10 10 0 0 1-10 9h-80a10 10 0 0 1-10-9z" fill="#a0a0a0"/></svg>
    <svg id="phone_back" width="240" height="480" viewBox="0 0 240 480"><rect width="240" height="480" rx="38" fill="#242424"/><rect x="1.500" y="1.500" width="237" height="477" rx="36.500" fill="none" stroke="#3b3b3b" stroke-width="3"/>
      <circle cx="120" cy="104" r="62" fill="#3b3b3b"/><circle cx="120" cy="104" r="56" fill="#101010"/><circle cx="120" cy="104" r="36" fill="#2b2b2b"/><circle cx="120" cy="104" r="23" fill="#101010"/><circle cx="108" cy="91" r="8" fill="#8d8d8d"/><circle cx="132" cy="117" r="3.500" fill="#5a5a5a"/><circle cx="203" cy="42" r="8" fill="#8d8d8d"/></svg>
    <svg id="cable" width="460" height="120" viewBox="0 0 460 120" style="margin-top:20px"><path d="M4 60H396" stroke="#8d8d8d" stroke-width="8" stroke-linecap="round"/><path d="M382 60h14" stroke="#ababab" stroke-width="14" stroke-linecap="round"/><rect x="396" y="45" width="42" height="30" rx="7" fill="#d6d6d6"/><rect x="438" y="51" width="20" height="18" rx="4" fill="#8d8d8d"/></svg>
    <svg id="frame" width="200" height="200" viewBox="0 0 200 200" style="margin-top:20px"><path d="M4 46V24A20 20 0 0 1 24 4h22M154 4h22a20 20 0 0 1 20 20v22M196 154v22a20 20 0 0 1-20 20h-22M46 196H24a20 20 0 0 1-20-20v-22" fill="none" stroke="#1d1d1d" stroke-width="8" stroke-linecap="round"/></svg>
    <svg id="pointer" width="30" height="42" viewBox="0 0 30 42" style="margin-top:20px"><path d="M3 2v29l7-6.600 4.700 11.200 5.300-2.200-4.700-11H25z" fill="#fff" stroke="#1d1d1d" stroke-width="2.200" stroke-linejoin="round"/></svg>
    <svg id="tap" width="60" height="60" viewBox="0 0 60 60" style="margin-top:20px"><circle cx="30" cy="30" r="27" fill="#fff" fill-opacity=".35" stroke="#fff" stroke-width="3"/></svg>`)
  await window.loadFile(join(out, 'things.html'))
  await sleep(300)
  const at = async (name, child, parent) => {
    const [a, b] = await run(`[${JSON.stringify(child)}, ${JSON.stringify(parent)}].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.x, r.y, r.width, r.height] })`)
    films.both.places.push([name, [a[0] - b[0], a[1] - b[1], a[2], a[3]]])
  }
  await at('CALL_PICTURE', '#call-picture', '#call')
  await at('LAPTOP_SCREEN', '#laptop-screen', '#laptop')
  await run(`document.querySelector('#call-picture').style.background = 'none'; 1`)
  for (const id of ['call', 'field_old', 'field_new', 'menu', 'menu_over', 'laptop', 'phone_back', 'cable', 'frame', 'pointer', 'tap']) await shoot(id, `#${id}`, { only: false })
  for (const film of ['wide', 'tall']) {
    for (const id of [...Object.keys(lines), 'name', 'tag', 'url', 'free']) {
      await shoot(`${film}-${id}`, `#${film}-${id}`, { film, only: false })
      Object.assign(films[film].sprites.at(-1), { id })
    }
  }
  window.destroy()
}

/** One Blood file for each film: a slot, a place and a size for every picture. */
function writeData(film) {
  const sprites = [...films.both.sprites, ...films[film].sprites]
  const number = (value) => (Math.round(value * 1000) / 1000).toFixed(3)
  writeFileSync(join(out, `${film}.blood`), `/// Written by promo/capture.cjs in the Remotia repository. Do not edit.
namespace bloodshot.remotia_${film}

pub const TALL: bool = ${film === 'tall'}

/// A picture, and where it was in its window. Sizes are in points of that window.
@derive(Copy)
pub struct Sprite { pub slot: u32, pub x: f32, pub y: f32, pub w: f32, pub h: f32 }

${sprites.map(({ name, id = name, x, y, w, h }, i) => `pub const ${id.toUpperCase()}: Sprite = Sprite { slot: ${i + 1}u32, x: ${x}.0, y: ${y}.0, w: ${w}.0, h: ${h}.0 }`).join('\n')}

${films.both.places.map(([name, [x, y, w, h]]) => `pub const ${name}: ui.Rect = ui.Rect { x: ${number(x)}, y: ${number(y)}, w: ${number(w)}, h: ${number(h)} }`).join('\n')}

pub fn pictures() -> Vec<bloodshot.ImageSpec> {
    [
${sprites.map(({ name }, i) => `        bloodshot.ImageSpec { slot: ${i + 1}u32, path: "target/remotia-art/${name}.png".clone() }`).join('\n')}
    ]
}
`)
  return sprites.length
}

// The moving pictures

/** How loud the film is, 30 times a second, so that the bars move to what is heard. */
function loudness() {
  const wav = readFileSync(sound)
  const start = wav.indexOf('data') + 8
  const step = 48000 / 30
  const levels = []
  for (let at = start; at + step * 4 <= wav.length; at += step * 4) {
    let power = 0
    for (let i = 0; i < step * 4; i += 2) power += (wav.readInt16LE(at + i) / 32768) ** 2
    levels.push(Math.sqrt(power / step / 2))
  }
  const loud = levels.slice(7 * 30, 21 * 30).sort((a, b) => a - b).at(-20)
  return levels.map((level) => Math.min(1, (level / loud) ** 1.3 * 0.9))
}

async function captureVideo() {
  const { window, run } = await open(200, 200, 1)
  writeFileSync(join(out, 'video.html'), '<!doctype html><meta charset="utf-8">')
  await window.loadFile(join(out, 'video.html'))
  await run(`Promise.all([import('${drawing}'), import('${asModule(root, 'src/phone/voice.js')}')]).then(([scenes, { Voice }]) => {
    // The app's own bars, with the size and the colours of the window and of an upright phone.
    const levels = ${JSON.stringify(loudness())}
    const bars = (ground, height, size) => (c, t) => {
      const voice = new Voice()
      for (const level of levels.slice(0, Math.round(t * 30) + 1).slice(-160)) voice.add(level)
      c.fillStyle = ground
      c.fillRect(0, 0, 1280, height)
      voice.draw(c, 1280, height, '#dcdcdc', size)
    }
    const module = { ...scenes, window: bars('#2e2e2e', 720, 1280), phone: bars('#1d1d1d', 1280, 340 * 1.6) }
    const canvas = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 })
    const c = canvas.getContext('2d')
    window.draw = async (kind, t, cues) => {
      canvas.height = kind === 'phone' ? 1280 : 720
      c.save(); module[kind](c, t, cues); c.restore()
      const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'))
      const bytes = new Uint8Array(await blob.arrayBuffer())
      let text = ''
      for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768))
      return btoa(text)
    }
    return 1 })`)
  const film = async (name, kind, from, seconds, cues = {}) => {
    const encoder = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'png', '-r', '30', '-i', '-',
      '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-threads', '2', '-crf', '12', '-g', '15', '-bf', '0',
      '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv', join(out, `${name}.mp4`)], { stdio: ['pipe', 'inherit', 'inherit'] })
    for (let i = 0; i < seconds * 30; i++) {
      const png = Buffer.from(await run(`draw('${kind}', ${from + i / 30}, ${JSON.stringify(cues)})`), 'base64')
      if (!encoder.stdin.write(png)) await once(encoder.stdin, 'drain')
      alive(`${name} ${i}`)
    }
    encoder.stdin.end()
    await once(encoder, 'close')
  }
  // Same clock as the film: it begins 20 seconds in, the hand goes up as soon as there is a picture, and nobody talks while muted.
  await film('front', 'front', 20, 9, { wave: 20.6, quiet: [[20.4, 21.6], [23, 30]] })
  await film('voice', 'window', 7, 14)
  await film('phone-voice', 'phone', 7, 5)
  await film('laptop-camera', 'laptop', 0, 6)
  await film('back', 'back', 0, 3)
  window.destroy()
}

app.on('window-all-closed', () => {})
app.whenReady().then(async () => {
  alive('start')
  if (video) await captureVideo()
  else {
    await captureApp()
    await capturePhone()
    await captureThings()
    console.log(writeData('wide'), writeData('tall'), 'pictures')
  }
  app.exit(0)
}).catch((error) => { console.error(error); app.exit(1) })
