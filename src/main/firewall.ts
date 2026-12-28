import { powershell } from './powershell'

/** True when a rule list from the Windows registry lets others connect to this program. */
export function allowsIncoming(rules: string[], program: string, profile: string): boolean {
  const matching = rules
    .map((rule) => rule.split('|').map((field) => field.split('=', 2) as [string, string?]))
    .filter((fields) => {
      const values = (name: string) => fields.filter(([key]) => key === name).map(([, value]) => value)
      const profiles = values('Profile')
      const protocols = values('Protocol')
      return (
        values('App')[0]?.toLowerCase() === program.toLowerCase() &&
        values('Active')[0] === 'TRUE' &&
        values('Dir')[0] === 'In' &&
        (profiles.length === 0 || profiles.includes(profile)) &&
        (protocols.length === 0 || protocols.includes('6'))
      )
    })
  const has = (action: string) =>
    matching.some((fields) => fields.some(([key, value]) => key === 'Action' && value === action))
  // Windows lets a block rule win over an allow rule.
  return has('Allow') && !has('Block')
}

const STATUS_SCRIPT = `
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\SharedAccess\\Parameters\\FirewallPolicy'
$category = [string](Get-NetConnectionProfile -InterfaceAlias $env:REMOTIA_INTERFACE -ErrorAction SilentlyContinue).NetworkCategory
$profile = switch ($category) { 'Private' { 'Private' } 'DomainAuthenticated' { 'Domain' } default { 'Public' } }
$key = switch ($profile) { 'Private' { 'StandardProfile' } 'Domain' { 'DomainProfile' } default { 'PublicProfile' } }
$name = [IO.Path]::GetFileName($env:REMOTIA_PROGRAM)
$rules = @((Get-ItemProperty "$base\\FirewallRules").PSObject.Properties |
  Where-Object { $_.Value -is [string] -and $_.Value.IndexOf($name, [StringComparison]::OrdinalIgnoreCase) -ge 0 } |
  ForEach-Object { [Environment]::ExpandEnvironmentVariables($_.Value) })
ConvertTo-Json -Compress @{ profile = $profile; enabled = (Get-ItemProperty "$base\\$key").EnableFirewall -eq 1; rules = $rules }
`

/** Windows can block incoming connections without ever asking, so the app has to check. */
export async function isBlockedByFirewall(networkInterface: string | undefined): Promise<boolean> {
  if (process.platform !== 'win32' || !networkInterface) return false
  try {
    const { stdout } = await powershell(STATUS_SCRIPT, {
      REMOTIA_INTERFACE: networkInterface,
      REMOTIA_PROGRAM: process.execPath,
    })
    const { profile, enabled, rules } = JSON.parse(stdout)
    return enabled && !allowsIncoming(rules, process.execPath, profile)
  } catch (error) {
    console.warn('Could not read the firewall settings', error)
    return false
  }
}

export function allowScript(program: string): string {
  const quoted = `'${program.replaceAll("'", "''")}'`
  return `
$program = ${quoted}
$key = 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\SharedAccess\\Parameters\\FirewallPolicy\\FirewallRules'
$old = @((Get-ItemProperty $key).PSObject.Properties | Where-Object {
  $_.Value -is [string] -and $_.Value -like '*|Dir=In|*' -and
  [Environment]::ExpandEnvironmentVariables($_.Value).IndexOf("|App=$program|", [StringComparison]::OrdinalIgnoreCase) -ge 0
} | ForEach-Object Name)
if ($old) { Remove-NetFirewallRule -Name $old }
New-NetFirewallRule -DisplayName 'Remotia' -Direction Inbound -Action Allow -Profile Any -RemoteAddress LocalSubnet -Program $program -ErrorAction Stop | Out-Null
`
}

/** Replaces this program's incoming rules with one for the local network. Windows asks for approval. */
export async function allowThroughFirewall(): Promise<void> {
  const encoded = Buffer.from(allowScript(process.execPath), 'utf16le').toString('base64')
  await powershell(
    `$ErrorActionPreference = 'Stop'; Start-Process powershell.exe -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-EncodedCommand','${encoded}'`,
  )
}
