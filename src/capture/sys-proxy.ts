import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { decodeCommandOutput } from './cert-trust.js';

export type WindowsProxySnapshot = {
    platform: 'win32';
    ProxyEnable: number;
    ProxyServer: string;
    ProxyOverride: string;
    AutoConfigURL: string;
};

export type MacProxyEndpoint = {
    enabled: boolean;
    server: string;
    port: string;
};

export type MacProxySnapshot = {
    platform: 'darwin';
    service: string;
    http: MacProxyEndpoint;
    https: MacProxyEndpoint;
    socks?: MacProxyEndpoint;
    bypassDomains: string[];
};

export type UnsupportedProxySnapshot = {
    platform: 'other';
    rawPlatform: string;
};

export type ProxyBackupRecord = {
    savedAt: string;
    proxyPort: number;
    snapshot: WindowsProxySnapshot | MacProxySnapshot | UnsupportedProxySnapshot;
};

const PROXY_BACKUP_REL = path.join('.runtime', 'proxy-backup.json');
const LOCAL_BYPASS_DOMAINS = ['localhost', '127.0.0.1', '*.local'];
let exitGuardInstalled = false;
let activeGuardRoot: string | null = null;

export function getProxyBackupPath(projectRoot: string): string {
    return path.join(projectRoot, PROXY_BACKUP_REL);
}

export function hasPendingProxyBackup(projectRoot: string): boolean {
    return existsSync(getProxyBackupPath(projectRoot));
}

function escapePowerShell(value: string): string {
    return value.replace(/'/g, "''");
}

function runExecFile(command: string, args: string[], timeoutMs = 15000): Promise<string> {
    return new Promise((resolve, reject) => {
        execFile(command, args, { windowsHide: true, timeout: timeoutMs, encoding: 'buffer' }, (error, stdout, stderr) => {
            const stdoutText = decodeCommandOutput(stdout);
            const stderrText = decodeCommandOutput(stderr);
            if (error) {
                reject(new Error(stderrText || stdoutText || error.message));
                return;
            }
            resolve(stdoutText);
        });
    });
}

function runExecFileSyncSafe(command: string, args: string[], timeoutMs = 8000): string {
    return execFileSync(command, args, {
        windowsHide: true,
        timeout: timeoutMs,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
}

function mergeWindowsProxyOverride(current: string, extra: string[]): string {
    const values = new Set(
        current
            .split(';')
            .map((item) => item.trim())
            .filter((item) => item.length > 0),
    );
    for (const item of extra) {
        values.add(item);
    }
    return Array.from(values).join(';');
}

function buildWindowsApplyScript(snapshot: WindowsProxySnapshot): string {
    return `
$path = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'
Set-ItemProperty $path ProxyEnable ${snapshot.ProxyEnable}
Set-ItemProperty $path ProxyServer '${escapePowerShell(snapshot.ProxyServer ?? '')}'
Set-ItemProperty $path ProxyOverride '${escapePowerShell(snapshot.ProxyOverride ?? '')}'
if ('${escapePowerShell(snapshot.AutoConfigURL ?? '')}' -ne '') {
    Set-ItemProperty $path AutoConfigURL '${escapePowerShell(snapshot.AutoConfigURL)}'
} elseif ((Get-ItemProperty $path).PSObject.Properties.Name -contains 'AutoConfigURL') {
    Remove-ItemProperty $path AutoConfigURL -ErrorAction SilentlyContinue
}
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class NativeWinInet {
    [DllImport("wininet.dll", SetLastError=true)]
    public static extern bool InternetSetOption(IntPtr hInternet, int dwOption, IntPtr lpBuffer, int dwBufferLength);
}
"@
[NativeWinInet]::InternetSetOption([IntPtr]::Zero, 39, [IntPtr]::Zero, 0) | Out-Null
[NativeWinInet]::InternetSetOption([IntPtr]::Zero, 37, [IntPtr]::Zero, 0) | Out-Null
`.trim();
}

async function readWindowsProxy(): Promise<WindowsProxySnapshot> {
    const script = `
$path = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'
$item = Get-ItemProperty $path
[pscustomobject]@{
    ProxyEnable = [int]($item.ProxyEnable)
    ProxyServer = [string]($item.ProxyServer)
    ProxyOverride = [string]($item.ProxyOverride)
    AutoConfigURL = [string]($item.AutoConfigURL)
} | ConvertTo-Json -Compress
`.trim();
    const output = await runExecFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]);
    const parsed = JSON.parse(output) as Omit<WindowsProxySnapshot, 'platform'>;
    return {
        platform: 'win32',
        ProxyEnable: Number(parsed.ProxyEnable ?? 0),
        ProxyServer: String(parsed.ProxyServer ?? ''),
        ProxyOverride: String(parsed.ProxyOverride ?? ''),
        AutoConfigURL: String(parsed.AutoConfigURL ?? ''),
    };
}

async function applyWindowsProxy(snapshot: WindowsProxySnapshot): Promise<void> {
    await runExecFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', buildWindowsApplyScript(snapshot)]);
}

function applyWindowsProxySync(snapshot: WindowsProxySnapshot): void {
    runExecFileSyncSafe('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', buildWindowsApplyScript(snapshot)]);
}

function parseMacProxyOutput(output: string): MacProxyEndpoint {
    const enabled = /^Enabled:\s*Yes$/im.test(output);
    const server = output.match(/^Server:\s*(.*)$/im)?.[1]?.trim() ?? '';
    const port = output.match(/^Port:\s*(.*)$/im)?.[1]?.trim() ?? '';
    return { enabled, server, port };
}

function parseMacBypassDomains(output: string): string[] {
    if (/There aren't any bypass domains/i.test(output)) {
        return [];
    }
    return output
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
}

/**
 * 精准定位 macOS 当前默认出口路由对应的活跃网络服务名（例如 Wi-Fi 或以太网），
 * 避免盲取 networksetup 列表第一项（如 Thunderbolt Bridge）。
 */
export async function detectActiveMacNetworkService(): Promise<string | null> {
    let defaultInterface: string | null = null;
    try {
        const routeOut = await runExecFile('/sbin/route', ['-n', 'get', 'default']);
        defaultInterface = routeOut.match(/^\s*interface:\s*(\S+)/m)?.[1]?.trim() ?? null;
    }
    catch {
        defaultInterface = null;
    }

    try {
        const orderOut = await runExecFile('/usr/sbin/networksetup', ['-listnetworkserviceorder']);
        const blocks = orderOut.split(/\n\s*\n/);
        if (defaultInterface) {
            for (const block of blocks) {
                const deviceMatch = block.match(/Device:\s*([^)\s]+)/);
                const nameMatch = block.match(/^\(\d+\)\s+(.+)$/m);
                if (deviceMatch && nameMatch && deviceMatch[1] === defaultInterface) {
                    const name = nameMatch[1].trim();
                    if (!name.startsWith('*')) {
                        return name;
                    }
                }
            }
        }
    }
    catch {
        // fallback below
    }

    try {
        const listOut = await runExecFile('/usr/sbin/networksetup', ['-listallnetworkservices']);
        const services = listOut
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter((line) => line.length > 0 && !line.startsWith('An asterisk') && !line.startsWith('*'));
        const preferred = services.find((name) => /wi-?fi|ethernet|usb|lan/i.test(name));
        return preferred ?? services[0] ?? null;
    }
    catch {
        return null;
    }
}

async function readMacProxy(): Promise<MacProxySnapshot> {
    const service = await detectActiveMacNetworkService();
    if (!service) {
        throw new Error('未检测到可用的 macOS 网络服务（请检查 Wi-Fi 或以太网连接）。');
    }

    const [httpOut, httpsOut, socksOut, bypassOut] = await Promise.all([
        runExecFile('/usr/sbin/networksetup', ['-getwebproxy', service]),
        runExecFile('/usr/sbin/networksetup', ['-getsecurewebproxy', service]),
        runExecFile('/usr/sbin/networksetup', ['-getsocksfirewallproxy', service]).catch(() => ''),
        runExecFile('/usr/sbin/networksetup', ['-getproxybypassdomains', service]).catch(() => ''),
    ]);

    return {
        platform: 'darwin',
        service,
        http: parseMacProxyOutput(httpOut),
        https: parseMacProxyOutput(httpsOut),
        socks: parseMacProxyOutput(socksOut),
        bypassDomains: parseMacBypassDomains(bypassOut),
    };
}

async function applyMacProxy(snapshot: MacProxySnapshot): Promise<void> {
    const { service, http, https, socks, bypassDomains } = snapshot;
    if (http.enabled && http.server) {
        await runExecFile('/usr/sbin/networksetup', ['-setwebproxy', service, http.server, http.port || '80']);
        await runExecFile('/usr/sbin/networksetup', ['-setwebproxystate', service, 'on']);
    }
    else {
        if (http.server) {
            await runExecFile('/usr/sbin/networksetup', ['-setwebproxy', service, http.server, http.port || '80']).catch(() => undefined);
        }
        await runExecFile('/usr/sbin/networksetup', ['-setwebproxystate', service, 'off']);
    }

    if (https.enabled && https.server) {
        await runExecFile('/usr/sbin/networksetup', ['-setsecurewebproxy', service, https.server, https.port || '443']);
        await runExecFile('/usr/sbin/networksetup', ['-setsecurewebproxystate', service, 'on']);
    }
    else {
        if (https.server) {
            await runExecFile('/usr/sbin/networksetup', ['-setsecurewebproxy', service, https.server, https.port || '443']).catch(() => undefined);
        }
        await runExecFile('/usr/sbin/networksetup', ['-setsecurewebproxystate', service, 'off']);
    }

    if (socks !== undefined) {
        if (socks.enabled && socks.server) {
            await runExecFile('/usr/sbin/networksetup', ['-setsocksfirewallproxy', service, socks.server, socks.port || '1080']);
            await runExecFile('/usr/sbin/networksetup', ['-setsocksfirewallproxystate', service, 'on']);
        }
        else {
            if (socks.server) {
                await runExecFile('/usr/sbin/networksetup', ['-setsocksfirewallproxy', service, socks.server, socks.port || '1080']).catch(() => undefined);
            }
            await runExecFile('/usr/sbin/networksetup', ['-setsocksfirewallproxystate', service, 'off']);
        }
    }

    const bypassArgs = bypassDomains.length > 0 ? bypassDomains : ['Empty'];
    await runExecFile('/usr/sbin/networksetup', ['-setproxybypassdomains', service, ...bypassArgs]).catch(() => undefined);
}

function applyMacProxySync(snapshot: MacProxySnapshot): void {
    const { service, http, https, socks, bypassDomains } = snapshot;
    if (http.enabled && http.server) {
        runExecFileSyncSafe('/usr/sbin/networksetup', ['-setwebproxy', service, http.server, http.port || '80']);
        runExecFileSyncSafe('/usr/sbin/networksetup', ['-setwebproxystate', service, 'on']);
    }
    else {
        if (http.server) {
            try {
                runExecFileSyncSafe('/usr/sbin/networksetup', ['-setwebproxy', service, http.server, http.port || '80']);
            }
            catch {
                // ignore server/port restore error during emergency shutdown
            }
        }
        runExecFileSyncSafe('/usr/sbin/networksetup', ['-setwebproxystate', service, 'off']);
    }

    if (https.enabled && https.server) {
        runExecFileSyncSafe('/usr/sbin/networksetup', ['-setsecurewebproxy', service, https.server, https.port || '443']);
        runExecFileSyncSafe('/usr/sbin/networksetup', ['-setsecurewebproxystate', service, 'on']);
    }
    else {
        if (https.server) {
            try {
                runExecFileSyncSafe('/usr/sbin/networksetup', ['-setsecurewebproxy', service, https.server, https.port || '443']);
            }
            catch {
                // ignore server/port restore error during emergency shutdown
            }
        }
        runExecFileSyncSafe('/usr/sbin/networksetup', ['-setsecurewebproxystate', service, 'off']);
    }

    if (socks !== undefined) {
        if (socks.enabled && socks.server) {
            runExecFileSyncSafe('/usr/sbin/networksetup', ['-setsocksfirewallproxy', service, socks.server, socks.port || '1080']);
            runExecFileSyncSafe('/usr/sbin/networksetup', ['-setsocksfirewallproxystate', service, 'on']);
        }
        else {
            if (socks.server) {
                try {
                    runExecFileSyncSafe('/usr/sbin/networksetup', ['-setsocksfirewallproxy', service, socks.server, socks.port || '1080']);
                }
                catch {
                    // ignore server/port restore error during emergency shutdown
                }
            }
            runExecFileSyncSafe('/usr/sbin/networksetup', ['-setsocksfirewallproxystate', service, 'off']);
        }
    }

    try {
        const bypassArgs = bypassDomains.length > 0 ? bypassDomains : ['Empty'];
        runExecFileSyncSafe('/usr/sbin/networksetup', ['-setproxybypassdomains', service, ...bypassArgs]);
    }
    catch {
        // ignore bypass restore error during emergency shutdown
    }
}

export type UpstreamProxyEndpoint = {
    host: string;
    port: number;
    protocol?: 'http' | 'socks5';
};

function parseSingleUpstreamCandidate(
    rawCandidate: string,
    selfPort: number,
    defaultProtocol: 'http' | 'socks5',
): UpstreamProxyEndpoint | null {
    let candidate = rawCandidate.trim();
    if (!candidate) return null;

    let protocol = defaultProtocol;
    if (/^socks5?:\/\//i.test(candidate)) {
        protocol = 'socks5';
        candidate = candidate.replace(/^socks5?:\/\//i, '');
    }
    else if (/^https?:\/\//i.test(candidate)) {
        protocol = 'http';
        candidate = candidate.replace(/^https?:\/\//i, '');
    }

    const lastColon = candidate.lastIndexOf(':');
    if (lastColon <= 0) return null;
    const host = candidate.slice(0, lastColon).trim().replace(/^\[|\]$/g, '');
    const port = Number(candidate.slice(lastColon + 1).trim());
    if (!host || !Number.isInteger(port) || port <= 0 || port > 65535) return null;
    if ((host === '127.0.0.1' || host === 'localhost' || host === '::1') && port === selfPort) return null;
    return { host, port, protocol };
}

export function parseUpstreamProxyServer(
    server: string,
    selfPort: number,
    defaultProtocol: 'http' | 'socks5' = 'http',
): UpstreamProxyEndpoint | null {
    const trimmed = server.trim();
    if (!trimmed) return null;

    // Windows ProxyServer can be "127.0.0.1:10808" or "http=127.0.0.1:10808;https=127.0.0.1:10808;socks=127.0.0.1:10808"
    if (trimmed.includes('=')) {
        const parts = trimmed.split(';').map((p) => p.trim()).filter(Boolean);
        const ordered: Array<{ value: string; protocol: 'http' | 'socks5' }> = [];
        for (const prefix of ['https=', 'http='] as const) {
            const found = parts.find((p) => p.toLowerCase().startsWith(prefix));
            if (found) {
                ordered.push({ value: found.slice(prefix.length), protocol: 'http' });
            }
        }
        for (const prefix of ['socks5=', 'socks='] as const) {
            const found = parts.find((p) => p.toLowerCase().startsWith(prefix));
            if (found) {
                ordered.push({ value: found.slice(prefix.length), protocol: 'socks5' });
            }
        }
        for (const part of parts) {
            if (!/^(https?|socks5?)=/i.test(part)) {
                ordered.push({ value: part.replace(/^[a-z0-9]+=/i, ''), protocol: defaultProtocol });
            }
        }
        for (const entry of ordered) {
            const parsed = parseSingleUpstreamCandidate(entry.value, selfPort, entry.protocol);
            if (parsed) return parsed;
        }
        return null;
    }

    return parseSingleUpstreamCandidate(trimmed, selfPort, defaultProtocol);
}

export async function enableLocalSystemProxy(
    projectRoot: string,
    port: number,
): Promise<{ service?: string; upstreamProxy?: UpstreamProxyEndpoint | null }> {
    const backupPath = getProxyBackupPath(projectRoot);
    await mkdir(path.dirname(backupPath), { recursive: true });

    let snapshot: WindowsProxySnapshot | MacProxySnapshot | UnsupportedProxySnapshot;
    if (process.platform === 'win32') {
        snapshot = await readWindowsProxy();
    }
    else if (process.platform === 'darwin') {
        snapshot = await readMacProxy();
    }
    else {
        throw new Error(`当前系统（${process.platform}）不支持自动修改系统代理，请改用「手机扫码模式」或「粘贴/HAR提取」。`);
    }

    // 仅在尚未存在备份时写入，防止重入覆盖真实原始快照
    if (!existsSync(backupPath)) {
        const record: ProxyBackupRecord = {
            savedAt: new Date().toISOString(),
            proxyPort: port,
            snapshot,
        };
        await writeFile(backupPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    }

    installProcessExitProxyGuard(projectRoot);

    if (snapshot.platform === 'win32') {
        const winSnap: WindowsProxySnapshot = snapshot;
        const upstreamProxy = winSnap.ProxyEnable
            ? parseUpstreamProxyServer(winSnap.ProxyServer, port)
            : null;
        await applyWindowsProxy({
            ...winSnap,
            ProxyEnable: 1,
            ProxyServer: `127.0.0.1:${port}`,
            ProxyOverride: mergeWindowsProxyOverride(winSnap.ProxyOverride, ['localhost', '127.0.0.1', '<local>']),
        });
        return { upstreamProxy };
    }

    const macSnap = snapshot as MacProxySnapshot;
    const upstreamCandidates: Array<UpstreamProxyEndpoint | null> = [
        macSnap.https.enabled && macSnap.https.server
            ? parseUpstreamProxyServer(`${macSnap.https.server}:${macSnap.https.port || '443'}`, port, 'http')
            : null,
        macSnap.http.enabled && macSnap.http.server
            ? parseUpstreamProxyServer(`${macSnap.http.server}:${macSnap.http.port || '80'}`, port, 'http')
            : null,
        macSnap.socks?.enabled && macSnap.socks.server
            ? parseUpstreamProxyServer(`${macSnap.socks.server}:${macSnap.socks.port || '1080'}`, port, 'socks5')
            : null,
    ];
    const upstreamEndpoint = upstreamCandidates.find((item): item is UpstreamProxyEndpoint => item !== null) ?? null;
    const mergedBypass = Array.from(new Set([...macSnap.bypassDomains, ...LOCAL_BYPASS_DOMAINS]));
    await applyMacProxy({
        platform: 'darwin',
        service: macSnap.service,
        http: { enabled: true, server: '127.0.0.1', port: String(port) },
        https: { enabled: true, server: '127.0.0.1', port: String(port) },
        socks: { enabled: false, server: '', port: '' },
        bypassDomains: mergedBypass,
    });
    return { service: macSnap.service, upstreamProxy: upstreamEndpoint };
}

export async function restoreSystemProxy(projectRoot: string, options: { forceDisableLocalPort?: number } = {}): Promise<{ restored: boolean; detail: string }> {
    const backupPath = getProxyBackupPath(projectRoot);

    if (existsSync(backupPath)) {
        try {
            const raw = await readFile(backupPath, 'utf8');
            const record = JSON.parse(raw) as ProxyBackupRecord;
            if (record.snapshot.platform === 'win32') {
                await applyWindowsProxy(record.snapshot as WindowsProxySnapshot);
            }
            else if (record.snapshot.platform === 'darwin') {
                await applyMacProxy(record.snapshot as MacProxySnapshot);
            }
            await unlink(backupPath).catch(() => undefined);
            return { restored: true, detail: '已按抓取前快照完整还原系统代理。' };
        }
        catch (error) {
            return {
                restored: false,
                detail: `还原系统代理快照失败：${error instanceof Error ? error.message : String(error)}`,
            };
        }
    }

    // 无备份但用户主动点「紧急恢复代理」时，仅当当前指向本机捕获端口时关闭代理
    if (options.forceDisableLocalPort != null) {
        const localAddr = `127.0.0.1:${options.forceDisableLocalPort}`;
        if (process.platform === 'win32') {
            const current = await readWindowsProxy();
            if (current.ProxyEnable && current.ProxyServer.includes(localAddr)) {
                await applyWindowsProxy({ ...current, ProxyEnable: 0 });
                return { restored: true, detail: `已关闭残留的本地捕获代理（${localAddr}）。` };
            }
            return { restored: false, detail: '当前系统代理未指向本地捕获端口，无需恢复。' };
        }
        if (process.platform === 'darwin') {
            const current = await readMacProxy();
            const portStr = String(options.forceDisableLocalPort);
            const httpHit = current.http.enabled && current.http.server === '127.0.0.1' && current.http.port === portStr;
            const httpsHit = current.https.enabled && current.https.server === '127.0.0.1' && current.https.port === portStr;
            if (httpHit || httpsHit) {
                await applyMacProxy({
                    ...current,
                    http: httpHit ? { enabled: false, server: '', port: '' } : current.http,
                    https: httpsHit ? { enabled: false, server: '', port: '' } : current.https,
                });
                return { restored: true, detail: `已关闭 ${current.service} 上残留的本地捕获代理（${localAddr}）。` };
            }
            return { restored: false, detail: `当前 ${current.service} 未启用本地捕获代理，系统网络正常。` };
        }
    }

    return { restored: false, detail: '未检测到待恢复的系统代理快照。' };
}

export function restoreSystemProxySync(projectRoot: string): boolean {
    const backupPath = getProxyBackupPath(projectRoot);
    if (!existsSync(backupPath)) {
        return false;
    }

    try {
        const raw = readFileSync(backupPath, 'utf8');
        const record = JSON.parse(raw) as ProxyBackupRecord;
        if (record.snapshot.platform === 'win32') {
            applyWindowsProxySync(record.snapshot as WindowsProxySnapshot);
        }
        else if (record.snapshot.platform === 'darwin') {
            applyMacProxySync(record.snapshot as MacProxySnapshot);
        }
        unlinkSync(backupPath);
        return true;
    }
    catch {
        return false;
    }
}

export function installProcessExitProxyGuard(projectRoot: string): void {
    activeGuardRoot = projectRoot;
    if (exitGuardInstalled) {
        return;
    }
    exitGuardInstalled = true;

    const cleanup = () => {
        if (activeGuardRoot) {
            restoreSystemProxySync(activeGuardRoot);
        }
    };

    process.once('exit', cleanup);
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
        process.on(signal, () => {
            cleanup();
            process.exit(0);
        });
    }
}

/**
 * 列出本机适合手机同 Wi-Fi 连接的局域网 IPv4 地址（优先 192.168/10/172 私网段，过滤 VPN/TUN 虚网地址）。
 */
export function getLanIpv4Addresses(): string[] {
    const interfaces = os.networkInterfaces();
    const prioritized: Array<{ address: string; score: number }> = [];

    for (const [name, entries] of Object.entries(interfaces)) {
        if (!entries || /utun|tun|tap|wg|tailscale|docker|vbox|vmnet|lo/i.test(name)) {
            continue;
        }
        for (const entry of entries) {
            if (entry.family !== 'IPv4' || entry.internal) {
                continue;
            }
            const ip = entry.address;
            if (ip.startsWith('169.254.') || ip.startsWith('198.18.') || ip.startsWith('198.19.')) {
                continue;
            }
            let score = 10;
            if (ip.startsWith('192.168.')) score = 100;
            else if (ip.startsWith('10.')) score = 80;
            else if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) score = 70;
            if (/en0|wlan|wi-?fi/i.test(name)) score += 20;
            prioritized.push({ address: ip, score });
        }
    }

    prioritized.sort((a, b) => b.score - a.score);
    return Array.from(new Set(prioritized.map((item) => item.address)));
}

export function writeProxyBackupForTest(projectRoot: string, record: ProxyBackupRecord): void {
    const backupPath = getProxyBackupPath(projectRoot);
    mkdirSync(path.dirname(backupPath), { recursive: true });
    writeFileSync(backupPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
}
