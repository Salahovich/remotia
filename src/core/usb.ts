import { type ChildProcess, execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { promisify } from 'node:util'
import type { UsbPhone } from '../shared/types'

const run = promisify(execFile)
const RESTART_MS = 3000
/** A phone that is still starting up shows itself before it can open a page. */
const RETRY_MS = 4000
const RETRIES = 5
const STUCK_CHECK_MS = 3000
/** Android restarts its connection when debugging is turned on, so one silent moment means nothing. */
const SILENT_CHECKS = 3

function findAdb(): string | undefined {
  const { REMOTIA_ADB, ANDROID_HOME, LOCALAPPDATA, PATH = '' } = process.env
  const name = process.platform === 'win32' ? 'adb.exe' : 'adb'
  return [
    REMOTIA_ADB,
    ANDROID_HOME && join(ANDROID_HOME, 'platform-tools', name),
    LOCALAPPDATA && join(LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools', name),
    ...PATH.split(delimiter).map((folder) => join(folder, name)),
  ].find((path) => path && existsSync(path)) as string | undefined
}

/**
 * Splits what `adb track-devices` prints into lists. Every list starts with its
 * length as four hexadecimal digits. Returns undefined when that is not so.
 */
export function listReader(): (chunk: string) => string[] | undefined {
  let buffered = ''
  return (chunk) => {
    // Windows turns line ends into two characters, which the lengths do not count.
    buffered += chunk.replaceAll('\r', '')
    const lists: string[] = []
    while (buffered.length >= 4) {
      if (!/^[0-9a-f]{4}/i.test(buffered)) return undefined
      const end = 4 + parseInt(buffered.slice(0, 4), 16)
      if (buffered.length < end) break
      lists.push(buffered.slice(4, end))
      buffered = buffered.slice(end)
    }
    return lists
  }
}

/**
 * Reads one list of `adb devices -l`. Phones go by the number of their connection,
 * because some do not tell their serial number.
 */
export const readPhones = (list: string): { id: string; status: 'device' | 'unauthorized'; model: string }[] =>
  list.split('\n').flatMap((line) => {
    const [, status] = /\s(device|unauthorized)\s/.exec(line) ?? []
    const [, id] = /\stransport_id:(\d+)/.exec(line) ?? []
    if (!id || (status !== 'device' && status !== 'unauthorized')) return []
    return [{ id, status, model: /\smodel:(\S+)/.exec(line)?.[1]?.replaceAll('_', ' ') ?? 'Phone' }]
  })

/**
 * Android phones on a cable. Each one gets a tunnel back to this computer, so
 * the page opens as "localhost". Browsers trust that name with the camera, and
 * no certificate is needed.
 */
export class UsbPhones {
  readonly phones = new Map<string, UsbPhone>()
  private readonly adb = findAdb()
  /** A phone is plugged in, but does not answer. */
  stuck = false
  private silentChecks = 0
  private stuckTimer?: NodeJS.Timeout
  private tracker?: ChildProcess
  private stopped = false

  constructor(
    private readonly port: number,
    /** Read each time, because the code can change. */
    private readonly key: () => string,
    private readonly isPlugged: () => boolean,
    private readonly changed: () => void,
  ) {}

  get available(): boolean {
    return this.adb !== undefined
  }

  /** Follows phones as they come and go, for as long as the app runs. */
  start(): void {
    if (!this.adb || this.stopped) return
    this.stuckTimer ??= setInterval(() => this.checkStuck(), STUCK_CHECK_MS)
    const tracker = spawn(this.adb, ['track-devices', '-l'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    this.tracker = tracker
    const read = listReader()
    tracker.stdout!.setEncoding('latin1').on('data', (chunk: string) => {
      const lists = read(chunk)
      // Lost track of where lists begin. Starting over sends a fresh one.
      if (!lists) return void tracker.kill()
      lists.forEach((list) => this.update(list))
    })
    tracker.once('error', (error) => console.warn('adb could not start', error))
    tracker.once('close', () => {
      if (!this.stopped) setTimeout(() => this.start(), RESTART_MS)
    })
  }

  stop(): void {
    this.stopped = true
    clearInterval(this.stuckTimer)
    this.tracker?.kill()
  }

  /** Opens the page on a phone. */
  async open(id: string, retries = 0): Promise<void> {
    const phone = this.phones.get(id)
    if (!phone || phone.state === 'unauthorized') return
    try {
      const adb = (...args: string[]) => run(this.adb!, ['-t', id, ...args], { windowsHide: true, timeout: 15_000 })
      await adb('reverse', `tcp:${this.port}`, `tcp:${this.port}`)
      const url = `http://localhost:${this.port}/#${this.key()}`
      await adb('shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', `'${url}'`)
      phone.state = 'ready'
    } catch (error) {
      phone.state = 'failed'
      console.warn('The page did not open on the phone', (error as { stderr?: string }).stderr || error)
      if (retries > 0) setTimeout(() => void this.open(id, retries - 1), RETRY_MS)
    }
    this.changed()
  }

  private update(list: string): void {
    const seen = new Set<string>()
    for (const { id, status, model } of readPhones(list)) {
      seen.add(id)
      const known = this.phones.get(id)
      const isNew = !known || known.state === 'unauthorized'
      const state = status === 'unauthorized' ? 'unauthorized' : isNew ? 'opening' : known.state
      this.phones.set(id, { id, model, state })
      if (state === 'opening' && isNew) void this.open(id, RETRIES)
    }
    for (const id of this.phones.keys()) if (!seen.has(id)) this.phones.delete(id)
    this.changed()
  }

  /** Windows can see a phone that adb gets no answer from, usually because of the cable or the port. */
  private checkStuck(): void {
    this.silentChecks = this.phones.size === 0 && this.isPlugged() ? this.silentChecks + 1 : 0
    const stuck = this.silentChecks >= SILENT_CHECKS
    if (stuck === this.stuck) return
    this.stuck = stuck
    this.changed()
  }
}
