import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)

export const powershell = (script: string, env: NodeJS.ProcessEnv = {}) =>
  run(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { env: { ...process.env, ...env }, windowsHide: true, maxBuffer: 8 << 20 },
  )
