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
 * Runs the maker's own setup without its window. VB-Audio allows that as long as
 * people are told whose it is, which the window of Remotia does. Fails when the
 * administrator prompt is declined.
 */
export async function installCable(folder: string): Promise<void> {
  await powershell(
    `$ErrorActionPreference = 'Stop'
Start-Process (Join-Path $env:REMOTIA_CABLE 'VBCABLE_Setup_x64.exe') -ArgumentList '-i', '-h' -WorkingDirectory $env:REMOTIA_CABLE -Verb RunAs -Wait`,
    { REMOTIA_CABLE: folder },
  )
}
