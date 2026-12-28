import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

const LOCAL_BYPASS_DOMAINS = ['localhost', '127.0.0.1', '::1', '*.local']

export interface MacProxyEndpoint {
  enabled: boolean
  server: string
  port: string
}

export interface MacServiceProxyState {
  service: string
  http: MacProxyEndpoint
  https: MacProxyEndpoint
  bypassDomains: string[]
}

export interface MacProxySnapshot {
  services: MacServiceProxyState[]
}

export function parseNetworkServices(stdout: string): string[] {
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('An asterisk') && !line.startsWith('*'))
}

export function parseMacProxyState(stdout: string): MacProxyEndpoint {
  const enabled = /^Enabled:[^\S\r\n]*Yes$/im.test(stdout)
  const server = stdout.match(/^Server:[^\S\r\n]*(.*)$/im)?.[1]?.trim() ?? ''
  const port = stdout.match(/^Port:[^\S\r\n]*(.*)$/im)?.[1]?.trim() ?? ''
  return { enabled, server, port }
}

export function parseMacBypassDomains(stdout: string): string[] {
  if (/There aren't any bypass domains/i.test(stdout)) {
    return []
  }
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
}

async function runNetworkSetup(args: string[], timeoutMs = 5000): Promise<string> {
  const { stdout } = await execFileAsync('networksetup', args, {
    timeout: timeoutMs,
    encoding: 'utf8',
  })
  return stdout
}

export async function listActiveMacServices(): Promise<string[]> {
  const stdout = await runNetworkSetup(['-listallnetworkservices'])
  return parseNetworkServices(stdout)
}

export async function readCurrentMacProxy(): Promise<MacProxySnapshot> {
  const services = await listActiveMacServices()
  const states: MacServiceProxyState[] = []

  for (const service of services) {
    try {
      const [httpOut, httpsOut, bypassOut] = await Promise.all([
        runNetworkSetup(['-getwebproxy', service]),
        runNetworkSetup(['-getsecurewebproxy', service]),
        runNetworkSetup(['-getproxybypassdomains', service]).catch(() => ''),
      ])
      states.push({
        service,
        http: parseMacProxyState(httpOut),
        https: parseMacProxyState(httpsOut),
        bypassDomains: parseMacBypassDomains(bypassOut),
      })
    } catch {
      // Skip services that do not support web proxy queries
    }
  }

  return { services: states }
}

/**
 * Enable HTTP & HTTPS system proxy pointing to 127.0.0.1:<port> on all active macOS network services.
 */
export async function enableLocalMacProxy(port: number): Promise<void> {
  const services = await listActiveMacServices()
  if (services.length === 0) {
    throw new Error('未检测到可用的 macOS 网络服务（请检查 Wi-Fi 或以太网连接）。')
  }

  const portStr = String(port)
  let appliedCount = 0

  for (const service of services) {
    try {
      await runNetworkSetup(['-setwebproxy', service, '127.0.0.1', portStr])
      await runNetworkSetup(['-setwebproxystate', service, 'on'])
      await runNetworkSetup(['-setsecurewebproxy', service, '127.0.0.1', portStr])
      await runNetworkSetup(['-setsecurewebproxystate', service, 'on'])
      await runNetworkSetup(['-setproxybypassdomains', service, ...LOCAL_BYPASS_DOMAINS]).catch(() => undefined)
      appliedCount++
    } catch {
      // Some virtual services (e.g. Thunderbolt Bridge) may fail; continue with others
    }
  }

  if (appliedCount === 0) {
    throw new Error('无法为任何 macOS 网络服务设置本地代理。')
  }
}

/**
 * Restore each macOS network service's HTTP/HTTPS proxy state and bypass domains from snapshot.
 */
export async function restoreMacProxy(snapshot: MacProxySnapshot | null): Promise<void> {
  if (!snapshot || snapshot.services.length === 0) {
    const services = await listActiveMacServices().catch(() => [])
    for (const service of services) {
      await runNetworkSetup(['-setwebproxystate', service, 'off']).catch(() => undefined)
      await runNetworkSetup(['-setsecurewebproxystate', service, 'off']).catch(() => undefined)
    }
    return
  }

  for (const svc of snapshot.services) {
    const { service, http, https, bypassDomains } = svc

    if (http.enabled && http.server) {
      await runNetworkSetup(['-setwebproxy', service, http.server, http.port || '80']).catch(() => undefined)
      await runNetworkSetup(['-setwebproxystate', service, 'on']).catch(() => undefined)
    } else {
      if (http.server) {
        await runNetworkSetup(['-setwebproxy', service, http.server, http.port || '80']).catch(() => undefined)
      }
      await runNetworkSetup(['-setwebproxystate', service, 'off']).catch(() => undefined)
    }

    if (https.enabled && https.server) {
      await runNetworkSetup(['-setsecurewebproxy', service, https.server, https.port || '443']).catch(() => undefined)
      await runNetworkSetup(['-setsecurewebproxystate', service, 'on']).catch(() => undefined)
    } else {
      if (https.server) {
        await runNetworkSetup(['-setsecurewebproxy', service, https.server, https.port || '443']).catch(() => undefined)
      }
      await runNetworkSetup(['-setsecurewebproxystate', service, 'off']).catch(() => undefined)
    }

    const bypassArgs = bypassDomains.length > 0 ? bypassDomains : ['Empty']
    await runNetworkSetup(['-setproxybypassdomains', service, ...bypassArgs]).catch(() => undefined)
  }
}
