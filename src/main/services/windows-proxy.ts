import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export interface ProxySnapshot {
  proxyEnable: string | null
  proxyServer: string | null
  proxyOverride: string | null
}

const REG_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'

export function parseRegQueryValue(stdout: string, name: string): string | null {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = stdout.match(new RegExp(`^\\s*${escaped}\\s+REG_\\w+\\s+(.+)$`, 'im'))
  return match ? match[1].trim() : null
}

async function regRead(name: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('reg', ['query', REG_KEY, '/v', name], {
      windowsHide: true,
      timeout: 1000,
    })
    return parseRegQueryValue(stdout, name)
  } catch {
    return null
  }
}

async function regWriteDword(name: string, value: number): Promise<void> {
  try {
    await execFileAsync('reg', ['add', REG_KEY, '/v', name, '/t', 'REG_DWORD', '/d', String(value), '/f'], {
      windowsHide: true,
      timeout: 1000,
    })
  } catch { /* best effort */ }
}

async function regWriteSz(name: string, value: string): Promise<void> {
  try {
    await execFileAsync('reg', ['add', REG_KEY, '/v', name, '/t', 'REG_SZ', '/d', value, '/f'], {
      windowsHide: true,
      timeout: 1000,
    })
  } catch { /* best effort */ }
}

async function regDelete(name: string): Promise<void> {
  try {
    await execFileAsync('reg', ['delete', REG_KEY, '/v', name, '/f'], {
      windowsHide: true,
      timeout: 1000,
    })
  } catch { /* value may not exist */ }
}

async function broadcastProxyChange(): Promise<void> {
  try {
    await execFileAsync('powershell', [
      '-NoProfile', '-Command',
      '$c = "[DllImport(\\"wininet.dll\\")]public static extern bool InternetSetOption(int h,int o,int b,int l);";' +
      'Add-Type -MemberDefinition $c -Name WI1 -PassThru|%{$_::InternetSetOption(0,39,0,0)}|Out-Null;' +
      'Add-Type -MemberDefinition $c -Name WI2 -PassThru|%{$_::InternetSetOption(0,37,0,0)}|Out-Null',
    ], { windowsHide: true, timeout: 2000 })
  } catch {
    // Registry write is sufficient for newly launched processes.
  }
}

export async function readCurrentProxy(): Promise<ProxySnapshot> {
  const [proxyEnable, proxyServer, proxyOverride] = await Promise.all([
    regRead('ProxyEnable'),
    regRead('ProxyServer'),
    regRead('ProxyOverride'),
  ])
  return { proxyEnable, proxyServer, proxyOverride }
}

/**
 * Enable system proxy pointing to 127.0.0.1:<port>.
 * Writes to HKCU — no admin rights required.
 */
export async function enableLocalProxy(port: number): Promise<void> {
  await Promise.all([
    regWriteDword('ProxyEnable', 1),
    regWriteSz('ProxyServer', `127.0.0.1:${port}`),
    regWriteSz('ProxyOverride', 'localhost;127.*;<local>'),
  ])
  await broadcastProxyChange()
}

/**
 * Restore system proxy to the saved snapshot.
 * If snapshot is null, disables proxy and removes proxy server/override values.
 */
export async function restoreProxy(snapshot: ProxySnapshot | null): Promise<void> {
  const tasks: Promise<void>[] = []

  if (snapshot?.proxyEnable != null) {
    const val = snapshot.proxyEnable === '0x0' || snapshot.proxyEnable === '0' ? 0 : 1
    tasks.push(regWriteDword('ProxyEnable', val))
  } else {
    tasks.push(regWriteDword('ProxyEnable', 0))
  }

  if (snapshot?.proxyServer != null) {
    tasks.push(regWriteSz('ProxyServer', snapshot.proxyServer))
  } else {
    tasks.push(regDelete('ProxyServer'))
  }

  if (snapshot?.proxyOverride != null) {
    tasks.push(regWriteSz('ProxyOverride', snapshot.proxyOverride))
  } else {
    tasks.push(regDelete('ProxyOverride'))
  }

  await Promise.all(tasks)
  await broadcastProxyChange()
}
