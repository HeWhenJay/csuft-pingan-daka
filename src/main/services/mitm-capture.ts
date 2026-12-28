import { EventEmitter } from 'node:events'
import { spawn, ChildProcess } from 'node:child_process'
import { Socket } from 'node:net'
import path from 'node:path'
import fs from 'node:fs'
import { app, shell } from 'electron'
import type { CaptureProgressEvent } from '../../shared/ipc-channels'
import { readCurrentProxy, enableLocalProxy, restoreProxy, type SystemProxySnapshot } from './system-proxy'

const PROXY_PORT = 8888
const WEB_UI_PORT = 8889
const ALLOW_HOSTS_REGEX = '^(simp\\.csuft\\.edu\\.cn|mitm\\.it)(:\\d+)?$'

export const captureEvents = new EventEmitter<{
  progress: [event: CaptureProgressEvent]
}>()

let mitmProcess: ChildProcess | null = null
let jsonlWatchers: fs.FSWatcher[] = []
let isCapturing = false
let processedIds = new Set<string>()
let candidates: MitmCandidate[] = []
let spawnedByUs = false
let originalProxySnapshot: SystemProxySnapshot | null = null
let certificatePageOpened = false

interface MitmCandidate {
  timestamp: string
  source: string
  url: string
  candidateOpenId: string
  matchedField: string
}

function now(): number {
  return performance.now()
}

interface ResolvedToolPaths {
  toolsDir: string
  mitmdumpPath: string
  mitmwebPath: string
  addonPath: string
  searched: string[]
}

// Cache resolved paths — never changes during a session
let _resolvedPaths: ResolvedToolPaths | null = null

function uniqueDirs(dirs: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []

  for (const dir of dirs.filter(Boolean)) {
    const normalized = path.resolve(dir)
    const key = process.platform === 'win32' ? normalized.toLowerCase() : normalized
    if (!seen.has(key)) {
      seen.add(key)
      result.push(normalized)
    }
  }

  return result
}

function getCandidateToolDirs(): string[] {
  const exeDir = path.dirname(process.execPath)

  return uniqueDirs([
    // 1. tools next to the real executable.
    path.join(exeDir, 'tools'),
    // 2. tools in the package root when the real app runs from app/.
    path.join(exeDir, '..', 'tools'),
    // 3. compatibility with older packages that used resources/tools.
    path.join(process.resourcesPath, 'tools'),
    // 4. development project root.
    path.join(process.cwd(), 'tools'),
    path.join(app.getAppPath(), 'tools'),
    path.join(app.getAppPath(), '..', 'tools'),
  ])
}

function isExecutableFile(filePath: string): boolean {
  if (!filePath || !fs.existsSync(filePath)) return false
  try {
    const stat = fs.statSync(filePath)
    if (!stat.isFile()) return false
    if (process.platform !== 'win32') {
      fs.accessSync(filePath, fs.constants.X_OK)
    }
    return true
  } catch {
    return false
  }
}

function getMitmToolCandidates(toolsDir: string): Array<{ mitmdumpPath: string; mitmwebPath: string }> {
  if (process.platform === 'win32') {
    return [{
      mitmdumpPath: path.join(toolsDir, 'mitmproxy', 'bin', 'mitmdump.exe'),
      mitmwebPath: path.join(toolsDir, 'mitmproxy', 'bin', 'mitmweb.exe'),
    }]
  }

  return [
    {
      mitmdumpPath: path.join(toolsDir, 'mitmproxy', 'mitmproxy.app', 'Contents', 'MacOS', 'mitmdump'),
      mitmwebPath: path.join(toolsDir, 'mitmproxy', 'mitmproxy.app', 'Contents', 'MacOS', 'mitmweb'),
    },
    {
      mitmdumpPath: path.join(toolsDir, 'mitmproxy', 'bin', 'mitmdump'),
      mitmwebPath: path.join(toolsDir, 'mitmproxy', 'bin', 'mitmweb'),
    },
  ]
}

function resolveToolPaths(): ResolvedToolPaths {
  if (_resolvedPaths) return _resolvedPaths

  const searched: string[] = []

  for (const toolsDir of getCandidateToolDirs()) {
    const addonPath = path.join(toolsDir, 'mitm', 'openid-capture-addon.py')
    const hasAddon = fs.existsSync(addonPath)

    for (const candidate of getMitmToolCandidates(toolsDir)) {
      searched.push(candidate.mitmdumpPath)

      if (hasAddon && isExecutableFile(candidate.mitmdumpPath)) {
        _resolvedPaths = {
          toolsDir,
          mitmdumpPath: candidate.mitmdumpPath,
          mitmwebPath: isExecutableFile(candidate.mitmwebPath) ? candidate.mitmwebPath : '',
          addonPath,
          searched,
        }
        return _resolvedPaths
      }
    }
  }

  _resolvedPaths = {
    toolsDir: '',
    mitmdumpPath: '',
    mitmwebPath: '',
    addonPath: getBuiltinAddonFallback(),
    searched,
  }
  return _resolvedPaths
}

/** Fallback: addon may be bundled inside resources (extraResources) */
function getBuiltinAddonFallback(): string {
  if (app.isPackaged) {
    const inResources = path.join(process.resourcesPath, 'tools', 'mitm', 'openid-capture-addon.py')
    if (fs.existsSync(inResources)) return inResources
  }
  return ''
}

function getJsonlPath(): string {
  const userDataDir = path.join(app.getPath('userData'), 'mitm')
  return path.join(userDataDir, 'captured-openids.jsonl')
}

function getFallbackJsonlPath(): string {
  const { toolsDir } = resolveToolPaths()
  if (toolsDir) {
    return path.join(toolsDir, 'mitm', 'captured-openids.jsonl')
  }
  return ''
}

export function getCaptureStatus(): boolean {
  return isCapturing
}

export function getCandidates(): MitmCandidate[] {
  return candidates
}

function getCertPlatformLabel(): string {
  return process.platform === 'darwin' ? 'macOS (Apple)' : 'Windows'
}

function getMissingToolHint(): string {
  if (process.platform === 'darwin') {
    return '请确认应用包内 tools/mitmproxy/mitmproxy.app 与 tools/mitm/openid-capture-addon.py 完整且具有可执行权限，或重新安装官方 .dmg 包。'
  }
  return '请把 CSUFT-Safe-Checkin.exe 与 tools 文件夹放在同一目录，或重新解压 CSUFT-Safe-Checkin-Complete-Package.7z。'
}

function emit(event: CaptureProgressEvent): void {
  captureEvents.emit('progress', event)
}

function checkPort(port: number, timeoutMs: number = 800): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new Socket()
    socket.setTimeout(timeoutMs)
    socket.on('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.on('timeout', () => {
      socket.destroy()
      resolve(false)
    })
    socket.on('error', () => {
      resolve(false)
    })
    socket.connect(port, '127.0.0.1')
  })
}

async function waitForPort(port: number, maxWaitMs: number = 10000): Promise<number> {
  const start = now()
  const interval = 300
  let elapsed = 0
  while (elapsed < maxWaitMs) {
    if (await checkPort(port, 300)) {
      return elapsed
    }
    await new Promise(r => setTimeout(r, interval))
    elapsed = (now() - start)
  }
  return -1
}

function getLocalIPs(): string[] {
  const { networkInterfaces } = require('node:os')
  const nets = networkInterfaces()
  const ips: string[] = []
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push(net.address)
      }
    }
  }
  return ips
}

function readCandidatesFromFile(filePath: string): MitmCandidate[] {
  if (!fs.existsSync(filePath)) return []
  const results: MitmCandidate[] = []
  try {
    const content = fs.readFileSync(filePath, 'utf-8')
    const lines = content.trim().split('\n')
    for (const line of lines) {
      try {
        const record = JSON.parse(line.trim())
        if (record.candidateOpenId && !processedIds.has(record.candidateOpenId)) {
          results.push(record)
          processedIds.add(record.candidateOpenId)
        }
      } catch { /* skip malformed */ }
    }
  } catch { /* skip read error */ }
  return results
}

function ensureJsonlFile(filePath: string): void {
  const dir = path.dirname(filePath)
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, '', 'utf-8')
    emit({
      type: 'log',
      message: `初始化抓取文件: ${filePath}`,
    })
  }
}

async function startJsonlWatchers(): Promise<number> {
  const t0 = now()
  const primaryPath = getJsonlPath()
  ensureJsonlFile(primaryPath)

  const fallbackPath = getFallbackJsonlPath()
  if (fallbackPath) {
    try { ensureJsonlFile(fallbackPath) } catch { /* fallback dir may not be writable */ }
  }

  processedIds.clear()

  const fromPrimary = readCandidatesFromFile(primaryPath)
  fromPrimary.forEach(c => processedIds.add(c.candidateOpenId))
  if (fallbackPath) {
    const fromFallback = readCandidatesFromFile(fallbackPath)
    fromFallback.forEach(c => processedIds.add(c.candidateOpenId))
  }

  const watchFile = (watchDir: string, filePath: string) => {
    if (!fs.existsSync(watchDir)) return null
    let lastSize = 0
    try { lastSize = fs.statSync(filePath).size } catch { /* file may not exist yet */ }

    const watcher = fs.watch(watchDir, (_eventType, filename) => {
      if (filename !== 'captured-openids.jsonl') return
      try {
        const stat = fs.statSync(filePath)
        if (stat.size !== lastSize) {
          lastSize = stat.size
          const newCandidates = readCandidatesFromFile(filePath)
          if (newCandidates.length > 0) {
            candidates.push(...newCandidates)
            emit({
              type: 'captured',
              message: `抓取到 ${newCandidates.length} 个候选 OpenId: ${newCandidates[0].candidateOpenId.substring(0, 10)}...`,
              openId: newCandidates[0].candidateOpenId,
            })
          }
        }
      } catch { /* ignore stat errors */ }
    })
    return watcher
  }

  const w1 = watchFile(path.dirname(primaryPath), primaryPath)
  if (w1) jsonlWatchers.push(w1)

  const fallbackDir = fallbackPath ? path.dirname(fallbackPath) : ''
  if (fallbackPath && fallbackDir !== path.dirname(primaryPath)) {
    const w2 = watchFile(fallbackDir, fallbackPath)
    if (w2) jsonlWatchers.push(w2)
  }

  emit({
    type: 'log',
    message: `正在监听: ${primaryPath}` + (fallbackPath && fallbackDir !== path.dirname(primaryPath) ? `, ${fallbackPath}` : ''),
  })

  const elapsed = Math.round(now() - t0)
  emit({ type: 'log', message: `Watcher 已启动，用时 ${elapsed}ms` })
  return elapsed
}

function stopJsonlWatchers(): void {
  for (const w of jsonlWatchers) {
    try { w.close() } catch { /* ignore */ }
  }
  jsonlWatchers = []
}

// Spawn mitmdump (default fast mode — no Web UI)
async function spawnMitmdump(mitmdumpPath: string, addonPath: string, jsonlPath: string, cwd: string): Promise<number> {
  const t0 = now()

  mitmProcess = spawn(mitmdumpPath, [
    '--listen-host', '127.0.0.1',
    '--listen-port', String(PROXY_PORT),
    '--allow-hosts', ALLOW_HOSTS_REGEX,
    '-s', addonPath,
  ], {
    cwd,
    stdio: ['pipe', 'pipe', 'pipe'],
    shell: false,
    windowsHide: true,
    env: {
      ...process.env,
      CSUFT_OPENID_CAPTURE_FILE: jsonlPath,
    },
  })

  spawnedByUs = true

  mitmProcess.stdout?.on('data', (data: Buffer) => {
    emit({ type: 'log', message: `[mitmdump] ${data.toString().trim().substring(0, 200)}` })
  })

  mitmProcess.stderr?.on('data', (data: Buffer) => {
    const text = data.toString().trim()
    if (text) {
      emit({ type: 'log', message: `[mitmdump] ${text.substring(0, 200)}` })
    }
  })

  mitmProcess.on('error', (err) => {
    emit({ type: 'error', message: `mitmdump 启动失败: ${err.message}` })
    spawnedByUs = false
    isCapturing = false
  })

  mitmProcess.on('exit', (code) => {
    if (code !== 0 && isCapturing) {
      emit({ type: 'error', message: `mitmdump 异常退出 (code: ${code})` })
    }
    mitmProcess = null
    spawnedByUs = false
    isCapturing = false
  })

  const elapsed = Math.round(now() - t0)
  return elapsed
}

// Spawn mitmweb (panel mode — with Web UI on 8889)
async function spawnMitmweb(mitmwebPath: string, addonPath: string, jsonlPath: string, cwd: string): Promise<number> {
  const t0 = now()

  // If mitmdump already running, kill it first
  if (mitmProcess && spawnedByUs) {
    try { mitmProcess.kill() } catch { /* ignore */ }
    mitmProcess = null
    await new Promise(r => setTimeout(r, 500))
  }

  mitmProcess = spawn(mitmwebPath, [
    '--listen-host', '127.0.0.1',
    '--listen-port', String(PROXY_PORT),
    '--web-host', '127.0.0.1',
    '--web-port', String(WEB_UI_PORT),
    '--allow-hosts', ALLOW_HOSTS_REGEX,
    '-s', addonPath,
  ], {
    cwd,
    stdio: ['pipe', 'pipe', 'pipe'],
    shell: false,
    windowsHide: true,
    env: {
      ...process.env,
      CSUFT_OPENID_CAPTURE_FILE: jsonlPath,
    },
  })

  spawnedByUs = true

  mitmProcess.stdout?.on('data', (data: Buffer) => {
    emit({ type: 'log', message: `[mitmweb] ${data.toString().trim().substring(0, 200)}` })
  })

  mitmProcess.stderr?.on('data', (data: Buffer) => {
    const text = data.toString().trim()
    if (text) {
      emit({ type: 'log', message: `[mitmweb] ${text.substring(0, 200)}` })
    }
  })

  mitmProcess.on('error', (err) => {
    emit({ type: 'error', message: `mitmweb 启动失败: ${err.message}` })
    spawnedByUs = false
    isCapturing = false
  })

  mitmProcess.on('exit', (code) => {
    if (code !== 0 && isCapturing) {
      emit({ type: 'error', message: `mitmweb 异常退出 (code: ${code})` })
    }
    mitmProcess = null
    spawnedByUs = false
    isCapturing = false
  })

  const elapsed = Math.round(now() - t0)
  return elapsed
}

// ======== Public API ========

export async function startCapture(): Promise<void> {
  if (isCapturing) return
  const totalStart = now()
  isCapturing = true
  spawnedByUs = false

  const jsonlPath = getJsonlPath()

  // Ensure userData mitm directory
  const jsonlDir = path.dirname(jsonlPath)
  if (!fs.existsSync(jsonlDir)) {
    fs.mkdirSync(jsonlDir, { recursive: true })
  }

  // Resolve tools
  const t0 = now()
  const { toolsDir, mitmdumpPath, mitmwebPath, addonPath, searched } = resolveToolPaths()

  // Log environment for debugging
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    emit({ type: 'log', message: `PORTABLE_EXECUTABLE_DIR = ${process.env.PORTABLE_EXECUTABLE_DIR}` })
  }
  if (toolsDir) {
    emit({ type: 'log', message: `使用工具目录 = ${toolsDir}` })
  }
  emit({ type: 'log', message: `工具检测用时 ${Math.round(now() - t0)}ms` })

  if (!mitmdumpPath) {
    const lines: string[] = [
      '未找到抓包工具。',
      '',
      '程序已搜索以下位置：',
    ]
    searched.forEach((p: string, i: number) => { lines.push(`  ${i + 1}. ${p}`) })
    lines.push('')
    if (process.env.PORTABLE_EXECUTABLE_DIR) {
      lines.push(`当前 PORTABLE_EXECUTABLE_DIR:`)
      lines.push(`  ${process.env.PORTABLE_EXECUTABLE_DIR}`)
      lines.push('')
    }
    lines.push(getMissingToolHint())

    emit({ type: 'error', message: lines.join('\n') })
    isCapturing = false
    return
  }

  emit({ type: 'checking_env', message: `mitmdump 已找到 = ${mitmdumpPath}` })
  if (mitmwebPath) {
    emit({ type: 'log', message: `mitmweb 面板可用 = ${mitmwebPath}` })
  }

  if (addonPath) {
    emit({ type: 'log', message: `addon 已找到 = ${addonPath}` })
  } else {
    emit({
      type: 'error',
      message: `mitmproxy addon 未找到。\n\n已搜索: ${searched.length > 0 ? searched[0] : '无'}\n\n请确保 tools/mitm/openid-capture-addon.py 存在。`,
    })
    isCapturing = false
    return
  }

  // Check if proxy port already open
  const proxyAlreadyUp = await checkPort(PROXY_PORT, 500)
  if (proxyAlreadyUp) {
    await startJsonlWatchers()
    const total = Math.round(now() - totalStart)
    emit({ type: 'log', message: `代理已运行，总用时 ${total}ms` })

    // Emit BEFORE autoSetupProxy so UI jumps to step 2 immediately
    emit({
      type: 'certificate_setup',
      message: [
        `代理已就绪 (127.0.0.1:${PROXY_PORT}) — 检测到已有代理运行`,
        '正在自动设置系统代理并打开证书安装页面。',
        '',
        `请在浏览器页面选择 ${getCertPlatformLabel()}，下载并安装证书。`,
      ].join('\n'),
    })

    // Run async — will emit waiting_for_wechat when done
    autoSetupProxy()
    return
  }

  // Start mitmdump (default fast mode)
  if (mitmdumpPath) {
    emit({ type: 'starting_debugger', message: '正在启动抓包代理 (mitmdump 快速模式)...' })

    try {
      const spawnTime = await spawnMitmdump(mitmdumpPath, addonPath, jsonlPath, toolsDir)
      emit({ type: 'log', message: `mitmdump 进程启动，用时 ${spawnTime}ms` })
    } catch (err) {
      emit({
        type: 'error',
        message: `抓包代理启动失败: ${err instanceof Error ? err.message : String(err)}`,
      })
      isCapturing = false
      return
    }

    // Wait for proxy port
    const waitTime = await waitForPort(PROXY_PORT, 10000)
    if (waitTime < 0) {
      doStopCapture()
      emit({
        type: 'error',
        message: '抓包代理启动超时，可能被杀毒软件拦截或端口被占用。',
      })
      return
    }

    emit({ type: 'log', message: `代理端口就绪，等待用时 ${Math.round(waitTime)}ms` })

    // Emit BEFORE autoSetupProxy so UI jumps to step 2 immediately
    emit({
      type: 'certificate_setup',
      message: [
        `代理已就绪 (127.0.0.1:${PROXY_PORT})`,
        '正在自动设置系统代理并打开证书安装页面。',
        '',
        `请在浏览器页面选择 ${getCertPlatformLabel()}，下载并安装证书。`,
      ].join('\n'),
    })

    // Run async — will emit waiting_for_wechat when done
    autoSetupProxy()

    await startJsonlWatchers()
  } else {
    // Fallback: try mitmweb if no mitmdump
    emit({ type: 'starting_debugger', message: '正在启动 mitmweb 面板模式...' })

    try {
      const spawnTime = await spawnMitmweb(mitmwebPath!, addonPath, jsonlPath, toolsDir)
      emit({ type: 'log', message: `mitmweb 进程启动，用时 ${spawnTime}ms` })
    } catch (err) {
      emit({
        type: 'error',
        message: `mitmweb 启动失败: ${err instanceof Error ? err.message : String(err)}`,
      })
      isCapturing = false
      return
    }

    const waitTime = await waitForPort(PROXY_PORT, 10000)
    if (waitTime < 0) {
      doStopCapture()
      emit({
        type: 'error',
        message: '抓包代理启动超时，可能被杀毒软件拦截或端口被占用。',
      })
      return
    }

    // Emit BEFORE autoSetupProxy so UI jumps to step 2 immediately
    emit({
      type: 'certificate_setup',
      message: [
        `代理已就绪 (127.0.0.1:${PROXY_PORT}) | Web UI: http://127.0.0.1:${WEB_UI_PORT}`,
        '正在自动设置系统代理并打开证书安装页面。',
        '',
        `请在浏览器页面选择 ${getCertPlatformLabel()}，下载并安装证书。`,
      ].join('\n'),
    })

    // Run async — will emit waiting_for_wechat when done
    autoSetupProxy()

    await startJsonlWatchers()
  }
}

export async function startPanel(): Promise<void> {
  const { toolsDir, mitmwebPath, addonPath, searched } = resolveToolPaths()

  if (!mitmwebPath) {
    const lines: string[] = [
      '未找到 mitmweb，无法启动面板。',
      '',
      '程序已搜索以下位置：',
    ]
    searched.forEach((p: string, i: number) => { lines.push(`  ${i + 1}. ${p}`) })
    lines.push('')
    lines.push(getMissingToolHint())

    emit({ type: 'error', message: lines.join('\n') })
    return
  }

  // Check if mitmdump is running (fast mode — no Web UI)
  const proxyUp = await checkPort(PROXY_PORT, 500)
  if (proxyUp && !(await checkPort(WEB_UI_PORT, 300))) {
    emit({
      type: 'error',
      message: [
        '当前为快速抓包模式，Web 面板不可用。',
        '如需面板请先停止抓包，然后使用面板模式重新启动。',
        '',
        '操作步骤：',
        '1. 点击"停止抓取"',
        '2. 点击"打开 mitmweb 面板"',
      ].join('\n'),
    })
    return
  }

  // If Web UI already running, just open it
  if (await checkPort(WEB_UI_PORT, 300)) {
    const { shell } = require('electron')
    shell.openExternal(`http://127.0.0.1:${WEB_UI_PORT}`)
    emit({ type: 'log', message: `mitmweb 面板已在运行: http://127.0.0.1:${WEB_UI_PORT}` })
    return
  }

  // Start fresh mitmweb
  if (mitmProcess && spawnedByUs) {
    try { mitmProcess.kill() } catch { /* ignore */ }
    mitmProcess = null
    await new Promise(r => setTimeout(r, 500))
  }

  isCapturing = true
  const jsonlPath = getJsonlPath()

  emit({ type: 'starting_debugger', message: '正在启动 mitmweb 面板模式...' })

  try {
    await spawnMitmweb(mitmwebPath, addonPath, jsonlPath, toolsDir)
  } catch (err) {
    emit({ type: 'error', message: `mitmweb 启动失败: ${err instanceof Error ? err.message : String(err)}` })
    isCapturing = false
    return
  }

  const waitTime = await waitForPort(PROXY_PORT, 10000)
  if (waitTime < 0) {
    doStopCapture()
    emit({ type: 'error', message: 'mitmweb 启动超时。' })
    return
  }

  const { shell } = require('electron')
  shell.openExternal(`http://127.0.0.1:${WEB_UI_PORT}`)

  const localIPs = getLocalIPs()
  const localIP = localIPs.length > 0 ? localIPs[0] : '127.0.0.1'

  // Emit BEFORE autoSetupProxy so UI jumps to step 2 immediately
  emit({
    type: 'certificate_setup',
    message: [
      `代理已就绪 (mitmweb 面板模式)`,
      `代理: 127.0.0.1:${PROXY_PORT} | Web UI: http://127.0.0.1:${WEB_UI_PORT}`,
      '',
      '正在自动设置系统代理并打开证书安装页面。',
      `请在浏览器页面选择 ${getCertPlatformLabel()}，下载并安装证书。`,
    ].join('\n'),
  })

  // Run async — will emit waiting_for_wechat when done
  autoSetupProxy()

  await startJsonlWatchers()
}

async function autoSetupProxy(): Promise<void> {
  // Only save the original snapshot once
  if (originalProxySnapshot === null) {
    originalProxySnapshot = await readCurrentProxy()
  }

  try {
    await enableLocalProxy(PROXY_PORT)
    emit({ type: 'log', message: '已自动设置系统代理 → 127.0.0.1:8888' })
  } catch {
    const manualSteps = process.platform === 'darwin'
      ? [
          '请手动打开系统设置 → 网络 → 当前网络 → 详细信息 → 代理：',
          '开启「网页代理 (HTTP)」与「安全网页代理 (HTTPS)」',
          '服务器：127.0.0.1  端口：8888',
        ]
      : [
          '请手动打开 Windows 设置：',
          '网络和 Internet → 代理 → 手动代理设置',
          '地址：127.0.0.1  端口：8888',
        ]
    emit({
      type: 'log',
      message: [
        '自动设置系统代理失败。',
        '',
        ...manualSteps,
        '',
        '然后点击下方"打开证书安装页面"按钮。',
      ].join('\n'),
    })
    return
  }

  // Open cert page in browser
  try {
    shell.openExternal('http://mitm.it')
    certificatePageOpened = true
    emit({ type: 'log', message: '已打开证书安装页面 http://mitm.it' })
  } catch {
    emit({ type: 'log', message: '打开证书页面失败，请手动访问 http://mitm.it' })
  }

  emit({
    type: 'waiting_for_wechat',
    message: [
      '系统代理已设置，证书页面已打开。',
      `请在浏览器中选择 ${getCertPlatformLabel()}，下载并安装证书。`,
      '安装完成后打开微信，进入学生工作部小程序。',
    ].join('\n'),
  })
}

export function openCertPage(): void {
  try {
    shell.openExternal('http://mitm.it')
    certificatePageOpened = true
  } catch {
    // User can open manually
  }
}

function doStopCapture(): void {
  stopJsonlWatchers()
  if (mitmProcess && spawnedByUs) {
    try { mitmProcess.kill() } catch { /* ignore */ }
    mitmProcess = null
  }
  spawnedByUs = false
  isCapturing = false
  processedIds.clear()
  candidates = []
}

export async function stopCapture(): Promise<void> {
  doStopCapture()

  // Restore original proxy settings
  if (originalProxySnapshot !== null) {
    try {
      await restoreProxy(originalProxySnapshot)
      emit({ type: 'log', message: '已恢复系统代理设置' })
    } catch {
      emit({
        type: 'error',
        message: process.platform === 'darwin'
          ? '系统代理恢复失败，请手动关闭系统设置里的网络代理。'
          : '系统代理恢复失败，请手动关闭 Windows 设置里的代理。',
      })
    }
    originalProxySnapshot = null
  }
  certificatePageOpened = false
}
