import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)

/** Names people know, by the program's file name. */
const NAMES: Record<string, string> = {
  'ms-teams': 'Microsoft Teams',
  teams: 'Microsoft Teams',
  zoom: 'Zoom',
  obs64: 'OBS',
  obs32: 'OBS',
  chrome: 'Chrome',
  msedge: 'Edge',
  firefox: 'Firefox',
  brave: 'Brave',
  opera: 'Opera',
  discord: 'Discord',
  slack: 'Slack',
  skype: 'Skype',
  telegram: 'Telegram',
  webex: 'Webex',
  ciscocollabhost: 'Webex',
  systemsettings: 'Windows settings',
  rundll32: 'Windows settings',
}

export const appName = (program: string): string => {
  const base = program.replace(/\.exe$/i, '')
  return NAMES[base.toLowerCase()] ?? base.charAt(0).toUpperCase() + base.slice(1)
}

export async function nameOfProcess(id: number): Promise<string> {
  const { stdout } = await run('tasklist', ['/fi', `PID eq ${id}`, '/fo', 'csv', '/nh'], { windowsHide: true })
  const program = /^"([^"]+)"/.exec(stdout.trim())?.[1]
  return program ? appName(program) : 'another app'
}
