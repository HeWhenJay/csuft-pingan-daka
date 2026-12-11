import { existsSync, mkdirSync, openSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { Socket } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { URL } from 'node:url';
import WebSocket, { type RawData } from 'ws';
import { decodeCommandOutput } from './cert-trust.js';
import { enableLocalSystemProxy, restoreSystemProxy } from './sys-proxy.js';

export type LegacyCaptureResult = {
    openid: string;
    matchedUrl: string;
};

export type DebuggerStatus = {
    installed: boolean;
    dependenciesInstalled: boolean;
    running: boolean;
    wsUrl: string;
    repoDir: string;
    logPath: string;
};

type PythonRuntime = {
    command: string;
    args: string[];
};

const WMPF_DEBUGGER_PATCH_MARKER = 'codex-wmpf-process-compat';

export function isPortOpen(port: number, host = '127.0.0.1'): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
        const socket = new Socket();
        socket.setTimeout(1200);
        socket.once('connect', () => {
            socket.destroy();
            resolve(true);
        });
        socket.once('timeout', () => {
            socket.destroy();
            resolve(false);
        });
        socket.once('error', () => {
            socket.destroy();
            resolve(false);
        });
        socket.connect(port, host);
    });
}

function getDebuggerPort(wsUrl: string) {
    return Number(new URL(wsUrl).port || '80');
}

export async function getDebuggerStatus(options: {
    debuggerDir: string;
    debuggerLogPath: string;
    debuggerWsUrl: string;
}): Promise<DebuggerStatus> {
    return {
        installed: existsSync(path.join(options.debuggerDir, '.git')),
        dependenciesInstalled: existsSync(path.join(options.debuggerDir, 'node_modules')),
        running: await isPortOpen(getDebuggerPort(options.debuggerWsUrl)),
        wsUrl: options.debuggerWsUrl,
        repoDir: options.debuggerDir,
        logPath: options.debuggerLogPath,
    };
}

type RunCommandOptions = {
    windowsHide?: boolean;
    timeoutMs?: number;
    timeoutHint?: string;
};

function runCommand(
    command: string,
    args: string[],
    cwd: string,
    onStatus?: (message: string, stage: string) => void,
    options?: RunCommandOptions,
) {
    return new Promise<void>((resolve, reject) => {
        const child = spawn(command, args, {
            cwd,
            windowsHide: options?.windowsHide ?? true,
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        const stdoutChunks: Buffer[] = [];
        const stderrChunks: Buffer[] = [];
        let timedOut = false;
        let timer: ReturnType<typeof setTimeout> | undefined;

        if (options?.timeoutMs && options.timeoutMs > 0) {
            timer = setTimeout(() => {
                timedOut = true;
                try {
                    child.kill();
                }
                catch {
                    // ignore kill error
                }
            }, options.timeoutMs);
        }

        child.stdout.on('data', (chunk: Buffer) => {
            stdoutChunks.push(chunk);
            const text = decodeCommandOutput(chunk);
            if (text && onStatus) onStatus(text, 'detail');
        });
        child.stderr.on('data', (chunk: Buffer) => {
            stderrChunks.push(chunk);
        });
        child.on('error', (err) => {
            if (timer) clearTimeout(timer);
            reject(err);
        });
        child.on('close', (code) => {
            if (timer) clearTimeout(timer);
            if (code === 0 && !timedOut) {
                resolve();
                return;
            }
            const stderrText = decodeCommandOutput(Buffer.concat(stderrChunks));
            const stdoutText = decodeCommandOutput(Buffer.concat(stdoutChunks));
            const detail = stderrText || stdoutText || `${command} exited with code ${code ?? -1}`;
            if (timedOut && options?.timeoutHint) {
                reject(new Error(`${options.timeoutHint}${detail ? `（输出：${detail}）` : ''}`));
                return;
            }
            reject(new Error(detail));
        });
    });
}

function runCommandCaptureOutput(command: string, args: string[], cwd: string) {
    return new Promise<string>((resolve, reject) => {
        const child = spawn(command, args, {
            cwd,
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        const stdoutChunks: Buffer[] = [];
        const stderrChunks: Buffer[] = [];
        child.stdout.on('data', (chunk: Buffer) => {
            stdoutChunks.push(chunk);
        });
        child.stderr.on('data', (chunk: Buffer) => {
            stderrChunks.push(chunk);
        });
        child.on('error', reject);
        child.on('close', (code) => {
            const stdoutText = decodeCommandOutput(Buffer.concat(stdoutChunks));
            const stderrText = decodeCommandOutput(Buffer.concat(stderrChunks));
            if (code === 0) resolve(stdoutText);
            else reject(new Error(stderrText || stdoutText || `${command} exited with code ${code ?? -1}`));
        });
    });
}

function runPowerShell(script: string) {
    return runCommandCaptureOutput('powershell.exe', ['-NoProfile', '-Command', script], process.cwd());
}

async function commandExists(command: string, root: string) {
    try {
        await runCommand(process.platform === 'win32' ? 'where.exe' : 'which', [command], root);
        return true;
    }
    catch {
        return false;
    }
}

async function waitForPort(port: number, timeoutMs: number) {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
        if (await isPortOpen(port)) return;
        await new Promise((resolve) => setTimeout(resolve, 500));
    }
    throw new Error(`等待本地端口 ${port} 超时。`);
}

async function waitForFile(filePath: string, timeoutMs: number) {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
        if (existsSync(filePath)) return;
        await new Promise((resolve) => setTimeout(resolve, 400));
    }
    throw new Error(`等待文件生成超时：${filePath}`);
}

async function canUsePythonRuntime(runtime: PythonRuntime, root: string) {
    try {
        const output = await runCommandCaptureOutput(
            runtime.command,
            [...runtime.args, '-c', 'import sys; print(sys.executable); print(sys.version)'],
            root,
        );
        const lines = output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        const executable = lines[0]?.toLowerCase() ?? '';
        const version = lines[1] ?? '';
        if (process.platform === 'win32') {
            if (executable.includes('\\windowsapps\\') || executable.includes('\\msys64\\') || /\[gcc\b/i.test(version)) {
                return false;
            }
        }
        return true;
    }
    catch {
        return false;
    }
}

async function resolveMitmdumpExecutable(root: string, mitmVenvDir: string): Promise<string | null> {
    const binDir = process.platform === 'win32'
        ? (existsSync(path.join(mitmVenvDir, 'Scripts')) ? path.join(mitmVenvDir, 'Scripts') : path.join(mitmVenvDir, 'bin'))
        : path.join(mitmVenvDir, 'bin');
    const localMitmdump = path.join(binDir, process.platform === 'win32' ? 'mitmdump.exe' : 'mitmdump');
    if (existsSync(localMitmdump)) {
        return localMitmdump;
    }

    try {
        const out = await runCommandCaptureOutput(process.platform === 'win32' ? 'where.exe' : 'which', ['mitmdump'], root);
        const first = out.split(/\r?\n/).map((line) => line.trim()).find(Boolean);
        if (first) return first;
    }
    catch {
        // ignore
    }

    const candidates: PythonRuntime[] = [];
    if (process.env.MITM_PYTHON_PATH?.trim()) {
        candidates.push({ command: process.env.MITM_PYTHON_PATH.trim(), args: [] });
    }
    for (const [cmd, args] of [['py', ['-3']], ['python', []], ['python3', []]] as Array<[string, string[]]>) {
        if (await commandExists(cmd, root)) {
            candidates.push({ command: cmd, args });
        }
    }

    for (const runtime of candidates) {
        if (!(await canUsePythonRuntime(runtime, root))) continue;
        const scriptName = process.platform === 'win32' ? 'mitmdump.exe' : 'mitmdump';
        try {
            const candidate = (await runCommandCaptureOutput(
                runtime.command,
                [...runtime.args, '-c', `import os, sysconfig; print(os.path.join(sysconfig.get_path("scripts"), "${scriptName}"))`],
                root,
            )).trim();
            if (candidate && existsSync(candidate)) {
                return candidate;
            }
        }
        catch {
            // ignore
        }
    }

    return null;
}

export async function captureOpenIdViaLegacyMitmproxy(options: {
    root: string;
    mitmHome: string;
    mitmVenvDir: string;
    mitmCaptureFile: string;
    mitmLogPath: string;
    mitmAddonPath: string;
    proxyPort: number;
    timeoutMs: number;
    signal?: AbortSignal;
    onStatus: (message: string, stage: string) => void;
}): Promise<LegacyCaptureResult> {
    const mitmdumpExecutable = await resolveMitmdumpExecutable(options.root, options.mitmVenvDir);
    if (!mitmdumpExecutable) {
        throw new Error('未检测到本机 mitmdump，请改用默认的「内置零依赖单域名捕获」引擎，或先自行安装 mitmproxy。');
    }

    mkdirSync(options.mitmHome, { recursive: true });
    await writeFile(options.mitmCaptureFile, '', 'utf8');

    const stdoutFd = openSync(options.mitmLogPath, 'a');
    const stderrFd = openSync(options.mitmLogPath, 'a');
    const certPath = path.join(os.homedir(), '.mitmproxy', process.platform === 'win32' ? 'mitmproxy-ca-cert.cer' : 'mitmproxy-ca-cert.pem');

    const child = spawn(mitmdumpExecutable, [
        '-q',
        '-s',
        options.mitmAddonPath,
        '--listen-host',
        '127.0.0.1',
        '--listen-port',
        String(options.proxyPort),
    ], {
        env: {
            ...process.env,
            MITM_OPENID_CAPTURE_FILE: options.mitmCaptureFile,
        },
        windowsHide: true,
        stdio: ['ignore', stdoutFd, stderrFd],
    });

    try {
        options.onStatus('正在启动备用 mitmproxy 本地代理。', 'launch');
        await waitForPort(options.proxyPort, 10000);
        await waitForFile(certPath, 10000);

        if (process.platform === 'darwin') {
            try {
                await runCommand('/usr/bin/security', ['verify-cert', '-c', certPath], options.root);
            }
            catch {
                options.onStatus('正在向 macOS 登录钥匙串安装 mitmproxy 根证书。', 'certificate');
                await runCommand('/usr/bin/security', [
                    'add-trusted-cert', '-r', 'trustRoot', '-k',
                    path.join(os.homedir(), 'Library', 'Keychains', 'login.keychain-db'),
                    certPath,
                ], options.root);
            }
        }
        else if (process.platform === 'win32') {
            options.onStatus('正在向 Windows 当前用户信任库安装 mitmproxy 根证书，请在弹出的「安全性警告」窗口中点击「是」确认…', 'certificate');
            await runCommand('certutil.exe', ['-user', '-addstore', 'Root', certPath], options.root, undefined, {
                windowsHide: false,
                timeoutMs: 60000,
                timeoutHint: `安装 mitmproxy 根证书超时：Windows「安全性警告」确认弹窗未被点击或被后台拦截。请先双击 ${certPath} 安装到「当前用户 -> 受信任的根证书颁发机构」，再重新开始捕获`,
            });
        }

        await enableLocalSystemProxy(options.root, options.proxyPort);
        options.onStatus('备用 mitmproxy 已就绪，请删除并重新打开微信平安打卡小程序点击登录。', 'ready');

        const startedAt = Date.now();
        while (Date.now() - startedAt < options.timeoutMs) {
            if (options.signal?.aborted) {
                throw new Error('OpenID 捕获已由用户手动取消。');
            }
            if (existsSync(options.mitmCaptureFile)) {
                const raw = await readFile(options.mitmCaptureFile, 'utf8');
                const lines = raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
                for (const line of lines.reverse()) {
                    const record = JSON.parse(line) as { openid?: string; matched_url?: string };
                    if (record.openid) {
                        return { openid: record.openid, matchedUrl: record.matched_url ?? '' };
                    }
                }
            }
            await new Promise((resolve) => setTimeout(resolve, 800));
        }

        throw new Error('等待 mitmproxy 捕获 OpenID 超时。');
    }
    finally {
        try {
            child.kill();
        }
        catch {
            // ignore
        }
        await restoreSystemProxy(options.root);
    }
}

export async function captureOpenIdViaWmpfDebugger(options: {
    root: string;
    toolHome: string;
    debuggerDir: string;
    debuggerLogPath: string;
    debuggerPidPath: string;
    debuggerRepoUrl: string;
    debuggerWsUrl: string;
    prepareTimeoutMs: number;
    captureTimeoutMs: number;
    signal?: AbortSignal;
    onStatus: (message: string, stage: string) => void;
}): Promise<LegacyCaptureResult> {
    const status = await getDebuggerStatus({
        debuggerDir: options.debuggerDir,
        debuggerLogPath: options.debuggerLogPath,
        debuggerWsUrl: options.debuggerWsUrl,
    });

    if (!status.running) {
        mkdirSync(options.toolHome, { recursive: true });
        if (!status.installed) {
            options.onStatus('正在克隆备用 WMPFDebugger 仓库。', 'clone');
            await runCommand(process.platform === 'win32' ? 'git.cmd' : 'git', ['clone', '--depth', '1', options.debuggerRepoUrl, options.debuggerDir], options.toolHome);
        }
        if (!existsSync(path.join(options.debuggerDir, 'node_modules'))) {
            options.onStatus('正在安装 WMPFDebugger 依赖。', 'install');
            await runCommand(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install'], options.debuggerDir);
        }
        const entryPath = path.join(options.debuggerDir, 'src', 'index.ts');
        if (existsSync(entryPath)) {
            const source = await readFile(entryPath, 'utf8');
            if (!source.includes(WMPF_DEBUGGER_PATCH_MARKER) && process.platform === 'win32') {
                const output = await runPowerShell(`Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'WeChatApp' } | Select-Object -First 1 Name | ConvertTo-Json -Compress`).catch(() => '');
                if (!output) {
                    options.onStatus('未检测到 WeChatAppEx 进程，请先打开微信小程序。', 'prepare');
                }
            }
        }

        const tsNodeBin = path.join(options.debuggerDir, 'node_modules', 'ts-node', 'dist', 'bin.js');
        if (!existsSync(tsNodeBin)) {
            throw new Error('WMPFDebugger 缺少 ts-node 依赖。');
        }
        const stdoutFd = openSync(options.debuggerLogPath, 'a');
        const stderrFd = openSync(options.debuggerLogPath, 'a');
        const child = spawn(process.execPath, [tsNodeBin, 'src/index.ts'], {
            cwd: options.debuggerDir,
            detached: true,
            windowsHide: true,
            stdio: ['ignore', stdoutFd, stderrFd],
        });
        child.unref();
        await writeFile(options.debuggerPidPath, String(child.pid), 'utf8');
        await waitForPort(getDebuggerPort(options.debuggerWsUrl), Math.min(options.prepareTimeoutMs, 45000));
    }

    return await new Promise<LegacyCaptureResult>((resolve, reject) => {
        const ws = new WebSocket(options.debuggerWsUrl);
        const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
        let nextId = 1;
        let settled = false;
        let matchedRequestId: string | null = null;

        const timeout = setTimeout(() => {
            fail(new Error('WMPFDebugger 等待登录请求超时。'));
        }, options.captureTimeoutMs);

        const finish = (result: LegacyCaptureResult) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            ws.close();
            resolve(result);
        };

        const fail = (error: Error) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            for (const item of pending.values()) item.reject(error);
            pending.clear();
            try { ws.close(); } catch { /* ignore */ }
            reject(error);
        };

        if (options.signal) {
            options.signal.addEventListener('abort', () => fail(new Error('OpenID 捕获已取消。')), { once: true });
        }

        const sendCommand = (method: string, params: Record<string, unknown> = {}) => {
            const id = nextId++;
            ws.send(JSON.stringify({ id, method, params }));
            return new Promise<unknown>((res, rej) => pending.set(id, { resolve: res, reject: rej }));
        };

        ws.on('open', async () => {
            try {
                await sendCommand('Network.enable');
                options.onStatus('已连接 WMPFDebugger，请在微信中点击登录。', 'ready');
            }
            catch (err) {
                fail(err instanceof Error ? err : new Error(String(err)));
            }
        });

        ws.on('message', async (raw: RawData) => {
            try {
                const message = JSON.parse(raw.toString()) as {
                    id?: number;
                    method?: string;
                    params?: Record<string, unknown>;
                    result?: Record<string, unknown>;
                    error?: { message?: string };
                };
                if (typeof message.id === 'number') {
                    const item = pending.get(message.id);
                    if (!item) return;
                    pending.delete(message.id);
                    if (message.error?.message) item.reject(new Error(message.error.message));
                    else item.resolve(message.result);
                    return;
                }
                if (message.method !== 'Network.responseReceived') return;
                const responseUrl = String((message.params?.response as { url?: string } | undefined)?.url ?? '');
                if (!responseUrl.includes('getOpenidByJsCode')) return;
                const requestId = String(message.params?.requestId ?? '');
                if (!requestId || matchedRequestId === requestId) return;
                matchedRequestId = requestId;
                const body = await sendCommand('Network.getResponseBody', { requestId }) as { body?: string; base64Encoded?: boolean };
                const text = body.base64Encoded ? Buffer.from(String(body.body ?? ''), 'base64').toString('utf8') : String(body.body ?? '');
                const parsed = JSON.parse(text) as { data?: unknown };
                const openid = typeof parsed?.data === 'string' ? parsed.data.trim() : '';
                if (!openid) throw new Error('目标接口响应中未包含 OpenID。');
                finish({ openid, matchedUrl: responseUrl });
            }
            catch (err) {
                fail(err instanceof Error ? err : new Error(String(err)));
            }
        });

        ws.on('error', (err) => fail(new Error(`连接 WMPFDebugger 失败：${err.message}`)));
        ws.on('close', () => {
            if (!settled) fail(new Error('WMPFDebugger 连接已断开。'));
        });
    });
}
