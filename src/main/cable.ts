import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { powershell } from './powershell'

const run = promisify(execFile)
const SERVICE = 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\VBAudioVACMME'

/** True once the driver is there, which can be before Windows shows its devices. */
export const isCableInstalled = (): Promise<boolean> =>
  run('reg', ['query', SERVICE, '/ve'], { windowsHide: true }).then(
    () => true,
    () => false,
  )

/**
 * Runs the maker's own setup and waits until it closes. It stays visible, since
 * VB-Audio allows including VB-CABLE as long as people can see whose it is.
 * Fails when the administrator prompt is declined.
 */
export async function installCable(folder: string): Promise<void> {
  await powershell(
    `$ErrorActionPreference = 'Stop'
Start-Process (Join-Path $env:REMOTIA_CABLE 'VBCABLE_Setup_x64.exe') -WorkingDirectory $env:REMOTIA_CABLE -Verb RunAs -Wait`,
    { REMOTIA_CABLE: folder },
  )
}
