import { contextBridge, ipcRenderer } from 'electron'
import type { AppState, RemotiaApi } from '../shared/types'

const call =
  (channel: string) =>
  async (...args: unknown[]) => {
    const result = await ipcRenderer.invoke(channel, ...args)
    if (result?.error) throw new Error(result.error)
    return result?.value
  }

const channels = [
  'getState',
  'openOnPhone',
  'disconnect',
  'changeCode',
  'allowThroughFirewall',
  'installCable',
  'updateSettings',
  'getStartAtLogin',
  'setStartAtLogin',
  'openLink',
] as const satisfies (keyof RemotiaApi)[]

contextBridge.exposeInMainWorld('remotia', {
  ...Object.fromEntries(channels.map((channel) => [channel, call(channel)])),
  onState: (listener: (state: AppState) => void) =>
    void ipcRenderer.on('state', (_event, state: AppState) => listener(state)),
})

// Pictures and sound skip the bridge above, which would copy them once more.
ipcRenderer.on('media', (event) => window.postMessage('media', '*', event.ports))
