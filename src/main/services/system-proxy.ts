import {
  readCurrentProxy as readCurrentWindowsProxy,
  enableLocalProxy as enableLocalWindowsProxy,
  restoreProxy as restoreWindowsProxy,
  type ProxySnapshot as WindowsProxySnapshot,
} from './windows-proxy'
import {
  readCurrentMacProxy,
  enableLocalMacProxy,
  restoreMacProxy,
  type MacProxySnapshot,
} from './macos-proxy'

export type SystemProxySnapshot =
  | { platform: 'win32'; data: WindowsProxySnapshot }
  | { platform: 'darwin'; data: MacProxySnapshot }
  | { platform: 'unsupported' }

export async function readCurrentProxy(): Promise<SystemProxySnapshot> {
  if (process.platform === 'win32') {
    return { platform: 'win32', data: await readCurrentWindowsProxy() }
  }
  if (process.platform === 'darwin') {
    return { platform: 'darwin', data: await readCurrentMacProxy() }
  }
  return { platform: 'unsupported' }
}

export async function enableLocalProxy(port: number): Promise<void> {
  if (process.platform === 'win32') {
    await enableLocalWindowsProxy(port)
    return
  }
  if (process.platform === 'darwin') {
    await enableLocalMacProxy(port)
    return
  }
  throw new Error(`当前系统 (${process.platform}) 不支持自动修改系统代理`)
}

export async function restoreProxy(snapshot: SystemProxySnapshot | null): Promise<void> {
  if (!snapshot) {
    if (process.platform === 'win32') {
      await restoreWindowsProxy(null)
    } else if (process.platform === 'darwin') {
      await restoreMacProxy(null)
    }
    return
  }

  if (snapshot.platform === 'win32') {
    await restoreWindowsProxy(snapshot.data)
  } else if (snapshot.platform === 'darwin') {
    await restoreMacProxy(snapshot.data)
  }
}
