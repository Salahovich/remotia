import { randomBytes } from 'node:crypto'
import { hostname } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  type IpcMainInvokeEvent,
  MessageChannelMain,
  type MessagePortMain,
  nativeTheme,
  Notification,
  session,
  shell,
} from 'electron'
import { PhoneCertificates } from '../core/certificates'
import { phoneInterfaces } from '../core/network'
import { PhoneServer } from '../core/phone-server'
import { JsonFile } from '../core/store'
import { UsbPhones } from '../core/usb'
import { type AppState, type FromMain, LINKS, type RemotiaApi, type Settings, type ToMain } from '../shared/types'
import { nameOfProcess } from './apps'
import { WindowsAudio } from './audio'
import { installCable, isCableInstalled } from './cable'
import { VirtualCamera } from './camera'
import { allowThroughFirewall, isBlockedByFirewall } from './firewall'
import { phonePluggedCheck } from './plugged'
import { canStartAtLogin, HIDDEN_FLAG, setStartAtLogin, startedAtLogin, startsAtLogin } from './startup'
import { TrayIcon } from './tray'

const here = dirname(fileURLToPath(import.meta.url))
const PORTS = { plain: 53541, encrypted: 53542, usb: 53543 }
const NETWORK_CHECK_MS = 5000
const APP_CHECK_MS = 700
const SPEAKERS_CHECK_MS = 2000
/** Windows may switch to a new sound device a moment after it appears. */
const NEW_DEVICE_MS = 6000

// Lets a second copy run beside the first during development.
if (process.env.REMOTIA_DATA_DIR) app.setPath('userData', process.env.REMOTIA_DATA_DIR)
// Phones cannot look up the names that would stand in for this computer's address.
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns')

interface Saved extends Settings {
  /** Part of the scanned code. Whoever has it can connect. */
  key: string
  explainedTray: boolean
  /** What Windows played on before it switched to the cable. */
  speakers?: string
}

const dataDir = join(app.getPath('userData'), 'remotia')
const newKey = (): string => randomBytes(16).toString('base64url')

let window: BrowserWindow | undefined
let media: MessagePortMain | undefined
let camera: VirtualCamera | undefined
let audio: WindowsAudio | undefined
let tray: TrayIcon | undefined
let saved: JsonFile<Saved>
let server: PhoneServer
let usb: UsbPhones
let quitting = false

const state: AppState = {
  networks: [],
  usb: { available: false, stuck: false, phones: [] },
  firewallBlocks: false,
  cableInstalled: false,
  settings: { theme: 'system', closeToTray: true },
}

const publish = (): void => window?.webContents.send('state', state)
const toWindow = (message: FromMain): void => media?.postMessage(message)

const chrome = () =>
  nativeTheme.shouldUseDarkColors
    ? { color: '#00000000', symbolColor: '#a8a8a8', background: '#242424' }
    : { color: '#00000000', symbolColor: '#5c5c5c', background: '#ececec' }

/** The window decodes what phones send, so it exists for as long as the app runs, shown or not. */
function createWindow(): void {
  const { background, ...overlay } = chrome()
  window = new BrowserWindow({
    width: 980,
    height: 700,
    minWidth: 720,
    minHeight: 560,
    show: false,
    title: 'Remotia',
    backgroundColor: background,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: { ...overlay, height: 48 },
    webPreferences: {
      preload: join(here, '../preload/index.cjs'),
      sandbox: true,
      // Other apps keep watching while this window is hidden or behind theirs.
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  })
  window.once('ready-to-show', () => {
    if (!startedAtLogin()) window?.show()
  })
  window.on('close', (event) => {
    if (quitting || !state.settings.closeToTray) return
    event.preventDefault()
    window?.hide()
    explainTray()
  })
  window.on('closed', () => (window = undefined))
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.webContents.on('did-finish-load', connectMedia)
  if (process.env.ELECTRON_RENDERER_URL) void window.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void window.loadFile(join(here, '../renderer/index.html'))
}

function focusWindow(): void {
  if (!window) return
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}

function explainTray(): void {
  if (saved.value.explainedTray || !Notification.isSupported()) return
  saved.value.explainedTray = true
  saved.save()
  const body = 'Your phone stays connected. Quit Remotia from the icon beside the clock.'
  const notification = new Notification({ title: 'Remotia is still running', body })
  notification.on('click', focusWindow)
  notification.show()
}

/** Gives the window its own line for pictures and sound. */
function connectMedia(): void {
  media?.close()
  // The page starts empty, so a phone from before a reload has to join again.
  server.disconnect()
  const { port1, port2 } = new MessageChannelMain()
  media = port1
  port1.on('message', ({ data }: { data: ToMain }) => {
    if (data.type === 'message') return server.send(data.message)
    camera?.write(data.rgba)
    toWindow({ type: 'written' })
  })
  port1.start()
  window?.webContents.postMessage('media', null, [port2])
}

async function checkCable(): Promise<void> {
  state.cableInstalled = await isCableInstalled()
  publish()
}

/** Follows which apps listen or watch, for the light on the computer and on the phone. */
let users = ''
async function checkApps(): Promise<void> {
  const ids = [...new Set([audio?.listener, camera?.reader])].filter((id) => id !== undefined)
  const now = ids.join()
  if (now === users) return
  users = now
  const names = await Promise.all(ids.map((id) => nameOfProcess(id).catch(() => 'another app')))
  // It may have changed again while the names were looked up.
  if (users !== now) return
  state.onAir = [...new Set(names)].join(' and ') || undefined
  tellPhone()
  tray?.update(state.onAir)
  publish()
}
const tellPhone = (): void => server.send({ type: 'live', app: state.onAir })

/** Notices when Windows plays everything into the cable, which leaves the speakers silent. */
function checkSpeakers(): void {
  if (!audio) return
  const { speakers } = audio.defaults
  if (speakers && speakers !== saved.value.speakers) {
    saved.value.speakers = speakers
    saved.save()
  }
  const silent = audio.silentSpeakers(saved.value.speakers)
  if (JSON.stringify(silent) === JSON.stringify(state.silentSpeakers)) return
  state.silentSpeakers = silent
  publish()
}

/** Windows likes to make a new sound device the one for everything. */
async function keepDefaults(change: () => Promise<void>): Promise<void> {
  const before = audio?.defaults
  await change()
  if (!audio || !before) return
  const end = Date.now() + NEW_DEVICE_MS
  const timer = setInterval(() => {
    audio?.restore(before)
    checkSpeakers()
    if (Date.now() > end) clearInterval(timer)
  }, 300)
}

/** Keeps the code to scan right when the computer moves to another network. */
let lastNetworks: string | undefined
async function checkNetworks(certificates: PhoneCertificates, ports: { plain: number; encrypted: number }): Promise<void> {
  const interfaces = await phoneInterfaces()
  const { key } = saved.value
  const current = JSON.stringify([interfaces, key])
  if (current === lastNetworks) return
  for (const { address } of interfaces) await certificates.ensure(address, hostname())
  state.networks = interfaces.map(({ address }) => ({
    address,
    url: `https://${address}:${ports.encrypted}/#${key}`,
    certificateUrl: `http://${address}:${ports.plain}/certificate`,
    fingerprint: certificates.authorityFor(address)!.fingerprint,
  }))
  lastNetworks = current
  publish()
  state.firewallBlocks = await isBlockedByFirewall(interfaces[0]?.name)
  publish()
}

class UserError extends Error {}

async function main(): Promise<void> {
  app.setAppUserModelId('com.remotia.app')
  await app.whenReady()
  saved = new JsonFile<Saved>(join(dataDir, 'settings.json'), { ...state.settings, key: '', explainedTray: false })
  if (!saved.value.key) saved.value.key = newKey()
  saved.flush()
  const { theme, closeToTray } = saved.value
  state.settings = { theme, closeToTray }
  nativeTheme.themeSource = theme

  const native = (name: 'camera' | 'audio') =>
    app.isPackaged
      ? join(process.resourcesPath, `remotia-${name}.dll`)
      : join(app.getAppPath(), `native/${name}/out/remotia-${name}.dll`)
  try {
    camera = new VirtualCamera(native('camera'), dataDir)
  } catch (error) {
    console.error('The camera did not start', error)
    state.cameraError = 'Windows did not accept the camera. Restart Remotia to try again.'
  }
  try {
    audio = new WindowsAudio(native('audio'))
  } catch (error) {
    console.error('Sound devices are not available', error)
  }

  const certificates = new PhoneCertificates(dataDir)
  server = new PhoneServer(certificates, saved.value.key, {
    computerName: () => hostname(),
    joined: (name, transport) => {
      toWindow({ type: 'phone', name, transport })
      tellPhone()
    },
    left: (expected) => toWindow({ type: 'left', expected }),
    message: (message) => toWindow({ type: 'message', message }),
    packet: (data) => toWindow({ type: 'packet', data }),
  })
  const ports = await server.start(PORTS)
  const refreshNetworks = () => checkNetworks(certificates, ports).catch((error) => console.warn('Network check failed', error))
  usb = new UsbPhones(ports.usb, () => saved.value.key, phonePluggedCheck(), () => {
    state.usb = { available: usb.available, stuck: usb.stuck, phones: [...usb.phones.values()] }
    publish()
  })
  state.usb.available = usb.available

  const handlers: Omit<RemotiaApi, 'onState'> = {
    getState: async () => state,
    openOnPhone: (id) => usb.open(id),
    disconnect: async () => server.disconnect('closed'),
    changeCode: async () => {
      saved.value.key = newKey()
      saved.flush()
      server.setKey(saved.value.key)
      await refreshNetworks()
    },
    allowThroughFirewall: async () => {
      try {
        await allowThroughFirewall()
      } catch {
        throw new UserError('Windows did not allow the change. An administrator has to approve it.')
      } finally {
        state.firewallBlocks = await isBlockedByFirewall((await phoneInterfaces())[0]?.name)
        publish()
      }
    },
    installCable: async () => {
      try {
        const folder = app.isPackaged ? join(process.resourcesPath, 'vb-cable') : join(app.getAppPath(), 'vendor/vb-cable')
        await keepDefaults(() => installCable(folder))
      } catch {
        throw new UserError('VB-CABLE was not installed. An administrator has to approve it.')
      } finally {
        await checkCable()
      }
      if (!state.cableInstalled) throw new UserError('VB-CABLE could not be installed. Restart the computer and try again.')
    },
    useSpeakers: async (id) => {
      if (!audio?.useSpeakers(id)) throw new UserError('Windows did not switch. Choose your speakers in the Windows sound settings.')
      checkSpeakers()
    },
    updateSettings: async (changes) => {
      const { theme = state.settings.theme, closeToTray = state.settings.closeToTray } = changes
      state.settings = { theme, closeToTray }
      Object.assign(saved.value, state.settings)
      saved.save()
      nativeTheme.themeSource = theme
      publish()
    },
    getStartAtLogin: async () => (canStartAtLogin() ? startsAtLogin() : undefined),
    setStartAtLogin: async (enabled) => setStartAtLogin(enabled),
    openLink: async (link) => {
      if (Object.hasOwn(LINKS, link)) await shell.openExternal(LINKS[link])
    },
  }
  for (const [name, handler] of Object.entries(handlers)) {
    ipcMain.handle(name, async (event: IpcMainInvokeEvent, ...args: unknown[]) => {
      if (event.senderFrame !== window?.webContents.mainFrame) return undefined
      try {
        return { value: await (handler as (...args: unknown[]) => unknown)(...args) }
      } catch (error) {
        if (!(error instanceof UserError)) console.error(`${name} failed`, error)
        return { error: error instanceof UserError ? error.message : 'Something went wrong. Try again.' }
      }
    })
  }
  session.defaultSession.setPermissionRequestHandler((_contents, permission, answer) =>
    answer(permission === 'media' || permission === 'speaker-selection'),
  )
  nativeTheme.on('updated', () => {
    const { background, ...overlay } = chrome()
    window?.setBackgroundColor(background)
    window?.setTitleBarOverlay(overlay)
  })

  createWindow()
  tray = new TrayIcon({ resources: join(here, '../../resources'), onOpen: focusWindow, onQuit: () => app.quit() })
  usb.start()
  void refreshNetworks()
  void checkCable()
  setInterval(refreshNetworks, NETWORK_CHECK_MS)
  setInterval(() => void checkApps(), APP_CHECK_MS)
  checkSpeakers()
  setInterval(checkSpeakers, SPEAKERS_CHECK_MS)
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', (_event, argv) => {
    if (!argv.includes(HIDDEN_FLAG)) focusWindow()
  })
  app.on('before-quit', () => (quitting = true))
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', () => {
    tray?.destroy()
    usb?.stop()
    server?.stop()
    camera?.close()
  })
  main().catch((error) => {
    dialog.showErrorBox('Remotia could not start', String(error))
    app.exit(1)
  })
} else {
  app.quit()
}
