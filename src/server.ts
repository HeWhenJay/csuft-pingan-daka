import 'dotenv/config';
import EventEmitter from 'node:events';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { createServer, get as httpGet, type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { URL } from 'node:url';
import unsafeDorm, { isLeaveRecordStatus } from './index.js';
import main, { type MainEvents } from './scripts/main.js';
import {
    type ScheduleConfig,
    ScheduleConfigError,
    computeNextRunAt,
    defaultScheduleConfig,
    loadScheduleConfig,
    saveScheduleConfig,
} from './scheduler.js';
import { applyRuntimeSchedule, getRuntimeScheduleStatus, type RuntimeScheduleDriver } from './runtime-scheduler.js';
import type { AuthTokenResponse, RecordStatus, TaskDetails } from './types.js';
import {
    loadAccountMeta,
    hashOpenId,
    recordAccountVerify,
    setAccountLabels,
    type AccountVerifySnapshot,
} from './account-meta.js';
import { ensureLocalCerts, buildIosMobileConfig } from './capture/cert-asn1.js';
import { installRootCa, isRootCaTrusted, uninstallRootCa } from './capture/cert-trust.js';
import {
    buildMobileSetupHtml,
    runSingleDomainMitmCapture,
    TARGET_SIGN_HOST,
} from './capture/mitm-proxy.js';
import { generateQrSvg } from './capture/qr-svg.js';
import {
    enableLocalSystemProxy,
    getLanIpv4Addresses,
    hasPendingProxyBackup,
    installProcessExitProxyGuard,
    restoreSystemProxy,
} from './capture/sys-proxy.js';
import { extractOpenIdsFromText } from './capture/text-extractor.js';
import {
    captureOpenIdViaLegacyMitmproxy,
    captureOpenIdViaWmpfDebugger,
    getDebuggerStatus,
    isPortOpen,
} from './capture/legacy-capture.js';
import { loadLogHistory, maskOpenId, readScheduleLogFile } from './logs-history.js';

// 本地 Web 服务入口（v2.0.0）：
// - 提供前端静态页面与开发代理
// - 内置零依赖纯 Node.js 单域名精准 OpenID 捕获代理（本机模式 + iPhone 局域网扫码 + 智能粘贴解析）
// - 系统级定时任务管理、账号连通性只读校验与 90 天打卡历史热力图
const PORT = Number(process.env.PORT ?? '3001');
const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, 'web', 'dist');
const WEB_DEV_SERVER_URL = process.env.WEB_DEV_SERVER_URL ?? 'http://127.0.0.1:4173';
const ENV_PATH = path.join(ROOT, '.env');
const TOOL_HOME = path.join(ROOT, '.codex-tools');
const CERTS_DIR = path.join(ROOT, '.runtime', 'certs');
const DEBUGGER_DIR = path.join(TOOL_HOME, 'WMPFDebugger');
const DEBUGGER_LOG_PATH = path.join(DEBUGGER_DIR, 'codex-debugger.log');
const DEBUGGER_PID_PATH = path.join(DEBUGGER_DIR, 'codex-debugger.pid');
const DEBUGGER_REPO_URL = process.env.WMPF_DEBUGGER_REPO_URL ?? 'https://github.com/186526/WMPFDebugger';
const DEBUGGER_WS_URL = process.env.WMPF_DEBUGGER_WS_URL ?? 'ws://127.0.0.1:62000';
const DEBUGGER_PREPARE_TIMEOUT_MS = Number(process.env.WMPF_DEBUGGER_PREPARE_TIMEOUT_MS ?? '60000');
const CAPTURE_TIMEOUT_MS = Number(process.env.OPENID_CAPTURE_TIMEOUT_MS ?? '120000');
const MITM_PROXY_PORT = Number(process.env.MITM_OPENID_PROXY_PORT ?? '8866');
const MITM_HOME = path.join(TOOL_HOME, 'mitmproxy');
const MITM_VENV_DIR = path.join(MITM_HOME, 'venv');
const MITM_CAPTURE_FILE = path.join(MITM_HOME, 'openid-capture.jsonl');
const MITM_LOG_PATH = path.join(MITM_HOME, 'mitmdump.log');
const MITM_ADDON_PATH = path.join(ROOT, 'src', 'mitm_openid_addon.py');
const ENABLE_WMPF_DEBUGGER_FALLBACK = /^(1|true|yes)$/i.test(process.env.ENABLE_WMPF_DEBUGGER_FALLBACK ?? '');

function readAppVersion(): string {
    try {
        const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { version?: string };
        return pkg.version ?? '2.0.0';
    }
    catch {
        return '2.0.0';
    }
}

const APP_VERSION = readAppVersion();

type Summary = {
    startedAt: string;
    completedAt?: string;
    loginSuccess: boolean;
    withinTimeWindow: boolean | null;
    signStatus: string | null;
    signedSuccess: boolean;
    alreadySigned: boolean;
    onLeave: boolean;
    account: null | {
        userName: string;
        schoolName: string;
        accountNo: string;
    };
    task: null | {
        taskName: string;
        signStartTime: string;
        signEndTime: string;
    };
    error: string | null;
};

type CaptureSummary = {
    startedAt: string;
    completedAt?: string;
    mode: 'pc' | 'lan';
    engine: 'builtin' | 'mitmproxy' | 'wmpf';
    openid: string | null;
    saved: boolean;
    cancelled?: boolean;
    matchedUrl: string | null;
    bypassedConnections?: number;
    error: string | null;
};

type ScheduleApiResponse = {
    config: ScheduleConfig;
    runtimeActive: boolean;
    durable: boolean;
    driver: RuntimeScheduleDriver;
    cronPattern: string | null;
    timezone: string;
    lastTriggeredAt: string | null;
    taskName: string | null;
    location: string | null;
    runtimeError: string | null;
};

let runInProgress = false;
let captureInProgress = false;
let activeCaptureAbort: AbortController | null = null;
let startupProxyHealedNotice: string | null = null;

function parseOpenIds(value: string | undefined): string[] {
    return (value ?? '')
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
}

function normalizeOpenIds(input: string | string[] | undefined): string[] {
    if (Array.isArray(input)) {
        return Array.from(new Set(input.map((item) => item.trim()).filter((item) => item.length > 0)));
    }
    return Array.from(new Set(parseOpenIds(input)));
}

async function readConfig() {
    const openids = normalizeOpenIds(process.env.openid);
    const openid = openids.join(',');
    const metaStore = await loadAccountMeta(ROOT);
    const caPemPath = path.join(CERTS_DIR, 'root-ca.pem');
    const caCerPath = path.join(CERTS_DIR, 'root-ca.cer');
    const certTrusted = existsSync(caPemPath)
        ? await isRootCaTrusted(caPemPath, caCerPath, 'CSUFT Pingan Daka Local CA').catch(() => false)
        : false;

    const accounts = openids.map((id) => {
        const record = metaStore.byHash[hashOpenId(id)];
        return {
            openid: id,
            masked: maskOpenId(id),
            label: record?.label ?? '',
            lastVerify: record?.lastVerify ?? null,
        };
    });

    return {
        openid,
        openids,
        accounts,
        hasOpenid: openid.length > 0,
        openidCount: openids.length,
        debuggerWsUrl: DEBUGGER_WS_URL,
        version: APP_VERSION,
        platform: process.platform,
        proxyPort: MITM_PROXY_PORT,
        targetHost: TARGET_SIGN_HOST,
        lanIps: getLanIpv4Addresses(),
        certTrusted,
        certExists: existsSync(caPemPath),
        proxyBackupPending: hasPendingProxyBackup(ROOT),
        startupProxyHealedNotice,
        captureActive: captureInProgress,
    };
}

async function saveOpenId(openid: string | string[], labels?: Record<string, string>) {
    const normalized = normalizeOpenIds(openid).join(',');
    let current = '';
    try {
        current = await readFile(ENV_PATH, 'utf8');
    }
    catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
            throw error;
        }
    }

    const lines = current.length > 0 ? current.split(/\r?\n/) : [];
    const nextLines = lines.filter((line) => line.length > 0 && !line.startsWith('openid='));
    nextLines.push(`openid=${normalized}`);

    await writeFile(ENV_PATH, `${nextLines.join('\n')}\n`, 'utf8');
    process.env.openid = normalized;

    if (labels && Object.keys(labels).length > 0) {
        await setAccountLabels(ROOT, labels);
    }
}

/**
 * 只读探活单个 OpenID：登录、读取最近任务和今日打卡状态（绝不触发实际提交签到）。
 */
async function verifySingleOpenId(openid: string): Promise<AccountVerifySnapshot> {
    const trimmed = openid.trim();
    const startedAt = Date.now();
    if (!trimmed) {
        return {
            valid: false,
            checkedAt: new Date().toISOString(),
            latencyMs: 0,
            error: 'OpenID 不能为空。',
        };
    }

    try {
        const client = new unsafeDorm({ openId: trimmed });
        const auth = await client.signInWithOpenId();
        if (!auth?.access_token) {
            throw new Error('服务端未返回有效访问令牌，请检查 OpenID 是否过期或填写错误。');
        }

        let taskName: string | undefined;
        let signStatusName: string | undefined;
        let alreadySigned: boolean | undefined;
        let isOnLeave: boolean | undefined;
        let signStartTime: string | undefined;
        let signEndTime: string | undefined;

        try {
            const tasks = await client.listTask(1, 5);
            if (tasks.length > 0) {
                taskName = tasks[0].taskName;
                const [detail, status] = await Promise.all([
                    client.getTask(tasks[0].taskId).catch(() => null),
                    client.getRecordStatus(tasks[0].taskId).catch(() => null),
                ]);
                if (detail) {
                    taskName = detail.taskName || taskName;
                    signStartTime = detail.signStartTime;
                    signEndTime = detail.signEndTime;
                }
                if (status) {
                    signStatusName = status.signStatusName;
                    alreadySigned = status.signStatus === 0;
                    isOnLeave = isLeaveRecordStatus(status, detail);
                }
            }
        }
        catch {
            // 登录已确认有效，任务查询失败不覆盖账号有效结论
        }

        const snapshot: AccountVerifySnapshot = {
            valid: true,
            checkedAt: new Date().toISOString(),
            latencyMs: Date.now() - startedAt,
            userName: auth.userName || undefined,
            schoolName: auth.schoolName || undefined,
            accountNo: auth.accountNo || undefined,
            taskName,
            signStatusName,
            alreadySigned,
            isOnLeave,
            signStartTime,
            signEndTime,
            error: null,
        };
        await recordAccountVerify(ROOT, trimmed, snapshot).catch(() => undefined);
        return snapshot;
    }
    catch (error) {
        const snapshot: AccountVerifySnapshot = {
            valid: false,
            checkedAt: new Date().toISOString(),
            latencyMs: Date.now() - startedAt,
            error: serializeError(error),
        };
        await recordAccountVerify(ROOT, trimmed, snapshot).catch(() => undefined);
        return snapshot;
    }
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown) {
    res.statusCode = statusCode;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(payload));
}

async function readJson<T>(req: IncomingMessage, maxBytes = 2 * 1024 * 1024): Promise<T> {
    const chunks: Buffer[] = [];
    let total = 0;

    for await (const chunk of req) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        total += buf.length;
        if (total > maxBytes) {
            throw new Error('请求体过大（上限 2MB）。');
        }
        chunks.push(buf);
    }

    const raw = Buffer.concat(chunks).toString('utf8').trim();
    if (!raw) {
        return {} as T;
    }
    return JSON.parse(raw) as T;
}

function serializeError(error: unknown) {
    if (error instanceof Error) {
        return error.message;
    }
    return String(error);
}

function formatLogPart(value: unknown): string {
    if (value instanceof Error) return value.message;
    if (typeof value === 'string') return value;
    return JSON.stringify(value);
}

function sendEvent(res: ServerResponse, event: string, payload: unknown) {
    if (res.writableEnded) return;
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

async function maybeServeStatic(res: ServerResponse, pathname: string) {
    const targetPath = pathname === '/'
        ? path.join(DIST_DIR, 'index.html')
        : path.join(DIST_DIR, pathname);
    const resolvedPath = path.resolve(targetPath);

    if (!resolvedPath.startsWith(path.resolve(DIST_DIR))) {
        sendJson(res, 403, { error: 'Forbidden' });
        return true;
    }

    try {
        const fileStats = await stat(resolvedPath);
        if (!fileStats.isFile()) return false;

        const ext = path.extname(resolvedPath);
        const contentType = ext === '.js'
            ? 'text/javascript; charset=utf-8'
            : ext === '.css'
                ? 'text/css; charset=utf-8'
                : ext === '.html'
                    ? 'text/html; charset=utf-8'
                    : ext === '.svg'
                        ? 'image/svg+xml'
                        : ext === '.png'
                            ? 'image/png'
                            : 'application/octet-stream';

        res.statusCode = 200;
        res.setHeader('Content-Type', contentType);
        createReadStream(resolvedPath).pipe(res);
        return true;
    }
    catch {
        if (pathname !== '/' && !path.extname(pathname)) {
            return maybeServeStatic(res, '/');
        }
        return false;
    }
}

function shouldProxyToWebDevServer(pathname: string) {
    return pathname === '/'
        || pathname.startsWith('/assets/')
        || pathname.startsWith('/src/')
        || pathname.startsWith('/node_modules/')
        || pathname.startsWith('/@vite')
        || pathname.startsWith('/@react-refresh')
        || pathname === '/favicon.ico'
        || pathname.endsWith('.js')
        || pathname.endsWith('.css')
        || pathname.endsWith('.map');
}

async function maybeProxyWebDevServer(req: IncomingMessage, res: ServerResponse, pathname: string, search: string) {
    if (req.method !== 'GET' || !shouldProxyToWebDevServer(pathname)) {
        return false;
    }

    const devServerUrl = new URL(WEB_DEV_SERVER_URL);
    const devServerReachable = await isPortOpen(Number(devServerUrl.port), devServerUrl.hostname);
    if (!devServerReachable) {
        return false;
    }

    return await new Promise<boolean>((resolve) => {
        const proxyRequest = httpGet(
            new URL(`${pathname}${search}`, WEB_DEV_SERVER_URL),
            (proxyResponse) => {
                res.statusCode = proxyResponse.statusCode ?? 502;
                for (const [headerName, headerValue] of Object.entries(proxyResponse.headers)) {
                    if (headerValue !== undefined) {
                        res.setHeader(headerName, headerValue);
                    }
                }
                proxyResponse.pipe(res);
                proxyResponse.once('end', () => resolve(true));
                proxyResponse.once('error', () => resolve(false));
            },
        );
        proxyRequest.once('error', () => resolve(false));
    });
}

async function buildScheduleResponse(config: ScheduleConfig): Promise<ScheduleApiResponse> {
    const runtime = getRuntimeScheduleStatus();
    return {
        config: {
            ...defaultScheduleConfig(),
            ...config,
            nextRunAt: computeNextRunAt(config),
        },
        runtimeActive: runtime.active,
        durable: runtime.durable,
        driver: runtime.driver,
        cronPattern: runtime.pattern,
        timezone: runtime.timezone,
        lastTriggeredAt: runtime.lastTriggeredAt,
        taskName: runtime.taskName,
        location: runtime.location,
        runtimeError: runtime.error,
    };
}

async function buildLanCaptureInfo() {
    const certs = await ensureLocalCerts(CERTS_DIR, TARGET_SIGN_HOST);
    const lanIps = getLanIpv4Addresses();
    const primaryLanIp = lanIps[0] ?? '127.0.0.1';
    const setupUrl = `http://${primaryLanIp}:${MITM_PROXY_PORT}/cert-setup`;
    const mobileConfigUrl = `http://${primaryLanIp}:${MITM_PROXY_PORT}/ca.mobileconfig`;
    const qrSvg = generateQrSvg(setupUrl, { size: 220, margin: 3 });

    return {
        lanIps,
        primaryLanIp,
        proxyPort: MITM_PROXY_PORT,
        targetHost: TARGET_SIGN_HOST,
        setupUrl,
        mobileConfigUrl,
        qrSvg,
        certCommonName: certs.ca.commonName,
        certFingerprint: certs.ca.fingerprintSha256,
        certNotAfter: certs.ca.notAfter,
    };
}

async function handleCaptureStream(req: IncomingMessage, res: ServerResponse, url: URL) {
    const rawMode = url.searchParams.get('mode') ?? 'pc';
    const mode: 'pc' | 'lan' = rawMode === 'lan' ? 'lan' : 'pc';
    const rawEngine = url.searchParams.get('engine') ?? 'builtin';
    const requestedEngine: 'builtin' | 'mitmproxy' = rawEngine === 'mitmproxy' ? 'mitmproxy' : 'builtin';

    if (captureInProgress) {
        res.statusCode = 409;
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        sendEvent(res, 'summary', {
            startedAt: new Date().toISOString(),
            completedAt: new Date().toISOString(),
            mode,
            engine: requestedEngine,
            openid: null,
            saved: false,
            matchedUrl: null,
            error: '当前已有 OpenID 捕获任务正在运行，请先取消后再试。',
        } satisfies CaptureSummary);
        res.end();
        return;
    }

    captureInProgress = true;
    const abortController = new AbortController();
    activeCaptureAbort = abortController;

    const summary: CaptureSummary = {
        startedAt: new Date().toISOString(),
        mode,
        engine: requestedEngine,
        openid: null,
        saved: false,
        cancelled: false,
        matchedUrl: null,
        bypassedConnections: 0,
        error: null,
    };

    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');

    req.on('close', () => {
        if (!abortController.signal.aborted && captureInProgress) {
            abortController.abort();
        }
    });

    const sendStatus = (message: string, stage: string) => {
        sendEvent(res, 'status', {
            stage,
            message,
            at: new Date().toISOString(),
        });
    };

    let systemProxyModified = false;

    try {
        if (requestedEngine === 'builtin') {
            sendStatus('正在准备本地单域名自签名证书（仅用于 simp.csuft.edu.cn）。', 'cert');
            const certs = await ensureLocalCerts(CERTS_DIR, TARGET_SIGN_HOST);

            if (mode === 'pc') {
                const trustResult = await installRootCa(certs.caPemPath, certs.caCerPath, certs.ca.commonName, {
                    onBeforeInstall: (platform) => {
                        if (platform === 'win32') {
                            sendStatus('正在向 Windows 当前用户信任库安装本地根证书，请在弹出的「安全性警告」窗口中点击「是」确认…', 'cert');
                        }
                        else if (platform === 'darwin') {
                            sendStatus('正在向 macOS 登录钥匙串安装本地根证书，如弹出系统密码 / 触控 ID 确认窗口请点击允许…', 'cert');
                        }
                    },
                });
                sendStatus(
                    trustResult.alreadyTrusted
                        ? '本地根证书已受系统信任，跳过重复安装。'
                        : '本地根证书已安装到当前用户信任库。',
                    'cert',
                );

                sendStatus(`正在临时启用本机代理 127.0.0.1:${MITM_PROXY_PORT}（已保存原始快照用于自动还原）。`, 'proxy');
                const proxyInfo = await enableLocalSystemProxy(ROOT, MITM_PROXY_PORT);
                systemProxyModified = true;
                if (proxyInfo.service) {
                    const protoLabel = proxyInfo.upstreamProxy?.protocol === 'socks5' ? 'SOCKS5 ' : '';
                    const chainHint = proxyInfo.upstreamProxy
                        ? `，并自动链式透明透传原有上级代理 ${protoLabel}${proxyInfo.upstreamProxy.host}:${proxyInfo.upstreamProxy.port}`
                        : '';
                    sendStatus(`已自动识别活跃网络服务「${proxyInfo.service}」并同步开启 HTTP / HTTPS 代理${chainHint}。`, 'proxy');
                }
                else if (proxyInfo.upstreamProxy) {
                    const protoLabel = proxyInfo.upstreamProxy.protocol === 'socks5' ? 'SOCKS5 ' : '';
                    sendStatus(`已自动链式透明透传原有上级代理 ${protoLabel}${proxyInfo.upstreamProxy.host}:${proxyInfo.upstreamProxy.port}，其它联网不受影响。`, 'proxy');
                }

                const hit = await runSingleDomainMitmCapture({
                    listenHost: '127.0.0.1',
                    listenPort: MITM_PROXY_PORT,
                    targetHost: TARGET_SIGN_HOST,
                    ca: certs.ca,
                    leaf: certs.leaf,
                    upstreamProxy: proxyInfo.upstreamProxy ?? null,
                    timeoutMs: CAPTURE_TIMEOUT_MS,
                    signal: abortController.signal,
                    onStatus: sendStatus,
                    onTelemetry: (telemetry) => {
                        summary.bypassedConnections = telemetry.bypassedConnections;
                        sendEvent(res, 'telemetry', telemetry);
                    },
                });

                summary.openid = hit.openid;
                summary.matchedUrl = hit.matchedUrl;
                summary.bypassedConnections = hit.bypassedConnections;
            }
            else {
                const lanInfo = await buildLanCaptureInfo();
                sendEvent(res, 'lan_info', lanInfo);
                sendStatus(
                    `局域网捕获服务已启动（${lanInfo.primaryLanIp}:${MITM_PROXY_PORT}），请用 iPhone Safari 扫码安装并信任证书后配置 Wi-Fi 代理。`,
                    'proxy',
                );

                const hit = await runSingleDomainMitmCapture({
                    listenHost: '0.0.0.0',
                    listenPort: MITM_PROXY_PORT,
                    targetHost: TARGET_SIGN_HOST,
                    ca: certs.ca,
                    leaf: certs.leaf,
                    lanHost: lanInfo.primaryLanIp,
                    timeoutMs: Math.max(CAPTURE_TIMEOUT_MS, 240000),
                    signal: abortController.signal,
                    onStatus: sendStatus,
                    onTelemetry: (telemetry) => {
                        summary.bypassedConnections = telemetry.bypassedConnections;
                        sendEvent(res, 'telemetry', telemetry);
                    },
                });

                summary.openid = hit.openid;
                summary.matchedUrl = hit.matchedUrl;
                summary.bypassedConnections = hit.bypassedConnections;
            }
        }
        else {
            try {
                const result = await captureOpenIdViaLegacyMitmproxy({
                    root: ROOT,
                    mitmHome: MITM_HOME,
                    mitmVenvDir: MITM_VENV_DIR,
                    mitmCaptureFile: MITM_CAPTURE_FILE,
                    mitmLogPath: MITM_LOG_PATH,
                    mitmAddonPath: MITM_ADDON_PATH,
                    proxyPort: MITM_PROXY_PORT,
                    timeoutMs: CAPTURE_TIMEOUT_MS,
                    signal: abortController.signal,
                    onStatus: sendStatus,
                });
                summary.openid = result.openid;
                summary.matchedUrl = result.matchedUrl;
            }
            catch (error) {
                if (!ENABLE_WMPF_DEBUGGER_FALLBACK || abortController.signal.aborted) {
                    throw error;
                }
                summary.engine = 'wmpf';
                sendStatus('mitmproxy 不可用，已按配置回退至 WMPFDebugger。', 'prepare');
                const result = await captureOpenIdViaWmpfDebugger({
                    root: ROOT,
                    toolHome: TOOL_HOME,
                    debuggerDir: DEBUGGER_DIR,
                    debuggerLogPath: DEBUGGER_LOG_PATH,
                    debuggerPidPath: DEBUGGER_PID_PATH,
                    debuggerRepoUrl: DEBUGGER_REPO_URL,
                    debuggerWsUrl: DEBUGGER_WS_URL,
                    prepareTimeoutMs: DEBUGGER_PREPARE_TIMEOUT_MS,
                    captureTimeoutMs: CAPTURE_TIMEOUT_MS,
                    signal: abortController.signal,
                    onStatus: sendStatus,
                });
                summary.openid = result.openid;
                summary.matchedUrl = result.matchedUrl;
            }
        }

        if (summary.openid) {
            await saveOpenId([...normalizeOpenIds(process.env.openid), summary.openid]);
            summary.saved = true;
            sendEvent(res, 'found', {
                openid: summary.openid,
                masked: maskOpenId(summary.openid),
                matchedUrl: summary.matchedUrl,
                bypassedConnections: summary.bypassedConnections ?? 0,
            });
        }
    }
    catch (error) {
        if (abortController.signal.aborted) {
            summary.cancelled = true;
            summary.error = '已取消 OpenID 捕获，并已恢复系统代理设置。';
        }
        else {
            summary.error = serializeError(error);
        }
        sendEvent(res, 'error', { message: summary.error, cancelled: summary.cancelled });
    }
    finally {
        if (systemProxyModified || hasPendingProxyBackup(ROOT)) {
            const restored = await restoreSystemProxy(ROOT);
            if (restored.restored) {
                sendStatus(restored.detail, 'restored');
            }
        }
        summary.completedAt = new Date().toISOString();
        sendEvent(res, 'summary', summary);
        if (!res.writableEnded) {
            res.end();
        }
        if (activeCaptureAbort === abortController) {
            activeCaptureAbort = null;
        }
        captureInProgress = false;
    }
}

async function handleSignInStream(res: ServerResponse, url: URL) {
    if (runInProgress) {
        res.statusCode = 409;
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        sendEvent(res, 'summary', {
            startedAt: new Date().toISOString(),
            completedAt: new Date().toISOString(),
            loginSuccess: false,
            withinTimeWindow: null,
            signStatus: null,
            signedSuccess: false,
            alreadySigned: false,
            onLeave: false,
            account: null,
            task: null,
            error: '当前已有签到任务正在执行。',
        } satisfies Summary);
        res.end();
        return;
    }

    const requestedOpenid = url.searchParams.get('openid')?.trim() ?? '';
    const openid = requestedOpenid || process.env.openid || '';
    const openids = parseOpenIds(openid);

    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');

    if (openids.length === 0) {
        sendEvent(res, 'summary', {
            startedAt: new Date().toISOString(),
            completedAt: new Date().toISOString(),
            loginSuccess: false,
            withinTimeWindow: null,
            signStatus: null,
            signedSuccess: false,
            alreadySigned: false,
            onLeave: false,
            account: null,
            task: null,
            error: '请先添加或捕获至少一个 OpenID 再执行打卡。',
        } satisfies Summary);
        res.end();
        return;
    }

    runInProgress = true;
    const summary: Summary = {
        startedAt: new Date().toISOString(),
        loginSuccess: false,
        withinTimeWindow: null,
        signStatus: null,
        signedSuccess: false,
        alreadySigned: false,
        onLeave: false,
        account: null,
        task: null,
        error: null,
    };

    let currentTaskDetail: TaskDetails | null = null;
    let realError: string | null = null;
    let timeWindowNotice: string | null = null;

    const events = new EventEmitter<MainEvents>();

    events.on('start', (activeOpenid) => {
        currentTaskDetail = null;
        sendEvent(res, 'start', { openid: maskOpenId(activeOpenid), at: new Date().toISOString() });
    });
    events.on('wait', (time) => {
        sendEvent(res, 'wait', { durationMs: time, at: new Date().toISOString() });
    });
    events.on('log', (...args) => {
        sendEvent(res, 'log', {
            message: args.map((item) => formatLogPart(item)).join(' ').replace(/\s+/g, ' ').trim(),
            at: new Date().toISOString(),
        });
    });
    events.on('signInResult', (_openid, signInResult: AuthTokenResponse) => {
        summary.loginSuccess = true;
        summary.account = {
            userName: signInResult.userName,
            schoolName: signInResult.schoolName,
            accountNo: signInResult.accountNo,
        };
        sendEvent(res, 'signInResult', summary.account);
    });
    events.on('taskDetail', (_openid, taskDetail: TaskDetails) => {
        currentTaskDetail = taskDetail;
        summary.withinTimeWindow = true;
        summary.task = {
            taskName: taskDetail.taskName,
            signStartTime: taskDetail.signStartTime,
            signEndTime: taskDetail.signEndTime,
        };
        sendEvent(res, 'taskDetail', summary.task);
    });
    events.on('signTimeInvalid', (_openid, startTime: string, endTime: string) => {
        summary.withinTimeWindow = false;
        timeWindowNotice = `当前时间不在签到窗口内：${startTime} - ${endTime}。`;
        sendEvent(res, 'signTimeInvalid', {
            signStartTime: startTime,
            signEndTime: endTime,
            message: timeWindowNotice,
        });
    });
    events.on('recordStatus', (_openid, recordStatus: RecordStatus) => {
        const isOnLeave = isLeaveRecordStatus(recordStatus, currentTaskDetail);
        summary.signStatus = recordStatus.signStatusName;
        summary.alreadySigned = summary.alreadySigned || recordStatus.signStatus === 0;
        summary.onLeave = summary.onLeave || isOnLeave;
        sendEvent(res, 'recordStatus', {
            signStatus: recordStatus.signStatus,
            signStatusName: recordStatus.signStatusName,
            signTime: recordStatus.signTime,
            taskName: recordStatus.taskName,
            isOnLeave,
        });
    });
    events.on('signRecordResponse', (_openid, signRecordResponse: boolean) => {
        summary.signedSuccess = summary.signedSuccess || signRecordResponse;
        sendEvent(res, 'signRecordResponse', { signedSuccess: signRecordResponse });
    });
    events.on('error', (error) => {
        realError = serializeError(error);
        summary.error = realError;
        sendEvent(res, 'error', { message: realError });
    });

    try {
        const loopResult = await main(openids, events);
        summary.onLeave = summary.onLeave || loopResult.leaveCount > 0;
        if (loopResult.failureCount === 0 && !realError) {
            summary.error = null;
        }
        else if (realError) {
            summary.error = realError;
        }
        else if (timeWindowNotice && !summary.signedSuccess && !summary.alreadySigned && !summary.onLeave) {
            summary.error = timeWindowNotice;
        }
    }
    catch (error) {
        realError = serializeError(error);
        summary.error = realError;
        sendEvent(res, 'error', { message: realError });
    }
    finally {
        summary.completedAt = new Date().toISOString();
        sendEvent(res, 'summary', summary);
        if (!res.writableEnded) {
            res.end();
        }
        runInProgress = false;
    }
}

const server = createServer(async (req, res) => {
    if (!req.url || !req.method) {
        sendJson(res, 400, { error: 'Bad Request' });
        return;
    }

    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

    try {
        if (req.method === 'GET' && url.pathname === '/api/health') {
            sendJson(res, 200, {
                ok: true,
                version: APP_VERSION,
                platform: process.platform,
                proxyBackupPending: hasPendingProxyBackup(ROOT),
                captureActive: captureInProgress,
            });
            return;
        }

        if (req.method === 'GET' && url.pathname === '/api/config') {
            sendJson(res, 200, await readConfig());
            return;
        }

        if (req.method === 'POST' && url.pathname === '/api/config') {
            const payload = await readJson<{
                openid?: string;
                openids?: string[] | string;
                labels?: Record<string, string>;
            }>(req);
            const openids = payload.openids ?? payload.openid ?? '';
            await saveOpenId(openids, payload.labels);
            sendJson(res, 200, await readConfig());
            return;
        }

        if (req.method === 'POST' && url.pathname === '/api/accounts/verify') {
            const payload = await readJson<{ openid?: string }>(req);
            const snapshot = await verifySingleOpenId(payload.openid ?? '');
            sendJson(res, 200, snapshot);
            return;
        }

        if (req.method === 'GET' && url.pathname === '/api/debugger/status') {
            sendJson(res, 200, await getDebuggerStatus({
                debuggerDir: DEBUGGER_DIR,
                debuggerLogPath: DEBUGGER_LOG_PATH,
                debuggerWsUrl: DEBUGGER_WS_URL,
            }));
            return;
        }

        if (req.method === 'GET' && url.pathname === '/api/schedule') {
            sendJson(res, 200, await buildScheduleResponse(await loadScheduleConfig()));
            return;
        }

        if (req.method === 'POST' && url.pathname === '/api/schedule') {
            const payload = await readJson<Partial<ScheduleConfig>>(req);
            const saved = await saveScheduleConfig(payload);
            await applyRuntimeSchedule(saved);
            sendJson(res, 200, await buildScheduleResponse(saved));
            return;
        }

        if (req.method === 'GET' && url.pathname === '/api/capture/lan-info') {
            sendJson(res, 200, await buildLanCaptureInfo());
            return;
        }

        if (req.method === 'POST' && url.pathname === '/api/capture/cancel') {
            if (activeCaptureAbort) {
                activeCaptureAbort.abort();
                sendJson(res, 200, { cancelled: true, message: '已请求中止当前 OpenID 捕获并还原代理。' });
            }
            else {
                const restored = await restoreSystemProxy(ROOT, { forceDisableLocalPort: MITM_PROXY_PORT });
                sendJson(res, 200, { cancelled: false, restored: restored.restored, message: restored.detail });
            }
            return;
        }

        if (req.method === 'POST' && url.pathname === '/api/capture/parse') {
            const payload = await readJson<{ rawText?: string }>(req);
            const candidates = extractOpenIdsFromText(payload.rawText ?? '');
            sendJson(res, 200, { candidates });
            return;
        }

        if (req.method === 'POST' && url.pathname === '/api/capture/restore-proxy') {
            if (activeCaptureAbort) {
                activeCaptureAbort.abort();
            }
            const result = await restoreSystemProxy(ROOT, { forceDisableLocalPort: MITM_PROXY_PORT });
            startupProxyHealedNotice = null;
            sendJson(res, 200, result);
            return;
        }

        if (req.method === 'GET' && url.pathname === '/api/capture/cert/status') {
            const certs = await ensureLocalCerts(CERTS_DIR, TARGET_SIGN_HOST);
            const trusted = await isRootCaTrusted(certs.caPemPath, certs.caCerPath, certs.ca.commonName);
            sendJson(res, 200, {
                exists: true,
                trusted,
                commonName: certs.ca.commonName,
                fingerprintSha256: certs.ca.fingerprintSha256,
                notAfter: certs.ca.notAfter,
                caPemPath: certs.caPemPath,
            });
            return;
        }

        if (req.method === 'POST' && url.pathname === '/api/capture/cert/install') {
            const certs = await ensureLocalCerts(CERTS_DIR, TARGET_SIGN_HOST);
            const installRes = await installRootCa(certs.caPemPath, certs.caCerPath, certs.ca.commonName);
            sendJson(res, 200, {
                trusted: true,
                alreadyTrusted: installRes.alreadyTrusted,
                commonName: certs.ca.commonName,
                fingerprintSha256: certs.ca.fingerprintSha256,
            });
            return;
        }

        if (req.method === 'DELETE' && url.pathname === '/api/capture/cert') {
            const caPemPath = path.join(CERTS_DIR, 'root-ca.pem');
            const result = await uninstallRootCa(CERTS_DIR, caPemPath, 'CSUFT Pingan Daka Local CA');
            sendJson(res, 200, result);
            return;
        }

        if (req.method === 'GET' && url.pathname === '/api/logs/history') {
            const daysParam = Number(url.searchParams.get('days') ?? '90');
            sendJson(res, 200, await loadLogHistory(ROOT, daysParam));
            return;
        }

        if (req.method === 'GET' && url.pathname === '/api/logs/file') {
            const rel = url.searchParams.get('rel') ?? '';
            if (!rel) {
                sendJson(res, 400, { error: '缺少日志相对路径 rel。' });
                return;
            }
            const content = await readScheduleLogFile(ROOT, rel, true);
            sendJson(res, 200, { relPath: rel, content });
            return;
        }

        // 本机直接访问证书引导/下载（与 8866 局域网端口保持一致）
        if (req.method === 'GET' && url.pathname === '/cert-setup') {
            const info = await buildLanCaptureInfo();
            res.statusCode = 200;
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.end(buildMobileSetupHtml({
                lanHost: info.primaryLanIp,
                proxyPort: MITM_PROXY_PORT,
                commonName: info.certCommonName,
            }));
            return;
        }

        if (req.method === 'GET' && (url.pathname === '/ca.cer' || url.pathname === '/ca.crt')) {
            const certs = await ensureLocalCerts(CERTS_DIR, TARGET_SIGN_HOST);
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/pkix-cert');
            res.setHeader('Content-Disposition', 'attachment; filename="csuft-pingan-ca.cer"');
            res.end(certs.ca.certDer);
            return;
        }

        if (req.method === 'GET' && url.pathname === '/ca.mobileconfig') {
            const info = await buildLanCaptureInfo();
            const certs = await ensureLocalCerts(CERTS_DIR, TARGET_SIGN_HOST);
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/x-apple-aspen-config');
            res.setHeader('Content-Disposition', 'attachment; filename="csuft-pingan-ca.mobileconfig"');
            res.end(buildIosMobileConfig(certs.ca.certDer, {
                commonName: certs.ca.commonName,
                lanHost: info.primaryLanIp,
                proxyPort: MITM_PROXY_PORT,
            }));
            return;
        }

        if (req.method === 'GET' && url.pathname === '/api/openid/capture/stream') {
            await handleCaptureStream(req, res, url);
            return;
        }

        if (req.method === 'GET' && url.pathname === '/api/sign-in/stream') {
            await handleSignInStream(res, url);
            return;
        }

        const proxied = await maybeProxyWebDevServer(req, res, url.pathname, url.search);
        if (proxied) return;

        const served = await maybeServeStatic(res, url.pathname);
        if (served) return;

        sendJson(res, 404, { error: 'Not Found' });
    }
    catch (error) {
        sendJson(res, error instanceof ScheduleConfigError ? 400 : 500, { error: serializeError(error) });
    }
});

async function bootstrap() {
    installProcessExitProxyGuard(ROOT);

    // 代理崩溃自愈：启动时若发现上次异常退出遗留的系统代理快照，立刻自动还原
    if (hasPendingProxyBackup(ROOT)) {
        const healed = await restoreSystemProxy(ROOT);
        startupProxyHealedNotice = healed.restored
            ? `检测到上次捕获未正常退出，启动时已自动还原系统代理（${healed.detail}）。`
            : healed.detail;
        console.warn(`[proxy-guard] ${startupProxyHealedNotice}`);
    }

    const config = await loadScheduleConfig();
    await applyRuntimeSchedule(config);
    server.listen(PORT, '127.0.0.1', () => {
        console.log(`CSUFT Pingan Daka v${APP_VERSION} listening on http://127.0.0.1:${PORT}`);
        console.log(`Schedule runtime active: ${getRuntimeScheduleStatus().active ? 'yes' : 'no'}`);
    });
}

bootstrap().catch((error) => {
    console.error('Failed to initialize server:', error);
    process.exit(1);
});
