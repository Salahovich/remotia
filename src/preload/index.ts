import { contextBridge, ipcRenderer } from 'electron'
import type { AppState, RemotiaApi } from '../shared/types'

const call =
  (channel: string) =>
  async (...args: unknown[]) => {
    const result = await ipcRenderer.invoke(channel, ...args)
    if (result?.error) throw new Error(result.error)
    return result?.value
  }

/** An object, so that forgetting one is a type error. */
const channels: Record<Exclude<keyof RemotiaApi, 'onState'>, true> = {
  getState: true,
  openOnPhone: true,
  disconnect: true,
  changeCode: true,
  allowThroughFirewall: true,
  installCable: true,
  useSpeakers: true,
  updateSettings: true,
  getStartAtLogin: true,
  setStartAtLogin: true,
  openLink: true,
}

contextBridge.exposeInMainWorld('remotia', {
  ...Object.fromEntries(Object.keys(channels).map((channel) => [channel, call(channel)])),
  onState: (listener: (state: AppState) => void) =>
    void ipcRenderer.on('state', (_event, state: AppState) => listener(state)),
})

// Pictures and sound skip the bridge above, which would copy them once more.
ipcRenderer.on('media', (event) => window.postMessage('media', '*', event.ports))
