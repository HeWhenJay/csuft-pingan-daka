import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';

type ExecFileOptions = {
    timeoutMs?: number;
    windowsHide?: boolean;
    timeoutHint?: string;
};

/**
 * Decode command stdout/stderr buffers, preferring strict UTF-8 and falling back
 * to GB18030/GBK for localized Chinese Windows tools such as certutil.exe and powershell.exe.
 */
export function decodeCommandOutput(raw: Buffer | string | undefined): string {
    if (!raw) {
        return '';
    }
    if (typeof raw === 'string') {
        return raw.trim();
    }
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(raw).trim();
    }
    catch {
        for (const encoding of ['gb18030', 'gbk'] as const) {
            try {
                return new TextDecoder(encoding).decode(raw).trim();
            }
            catch {
                // try next encoding fallback
            }
        }
        return raw.toString('utf8').trim();
    }
}

function runExecFile(command: string, args: string[], options: number | ExecFileOptions = 20000): Promise<string> {
    const resolved: ExecFileOptions = typeof options === 'number' ? { timeoutMs: options } : options;
    const timeoutMs = resolved.timeoutMs ?? 20000;
    const windowsHide = resolved.windowsHide ?? true;

    return new Promise((resolve, reject) => {
        execFile(
            command,
            args,
            { windowsHide, timeout: timeoutMs, encoding: 'buffer' },
            (error, stdout, stderr) => {
                const stdoutText = decodeCommandOutput(stdout);
                const stderrText = decodeCommandOutput(stderr);
                if (error) {
                    const detail = stderrText || stdoutText || error.message;
                    if (error.killed && resolved.timeoutHint) {
                        reject(new Error(`${resolved.timeoutHint}${detail ? `（输出：${detail}）` : ''}`));
                        return;
                    }
                    reject(new Error(detail));
                    return;
                }
                resolve(stdoutText);
            },
        );
    });
}

function escapePowerShell(value: string): string {
    return value.replace(/'/g, "''");
}

function getMacLoginKeychainPath(): string {
    return path.join(os.homedir(), 'Library', 'Keychains', 'login.keychain-db');
}

export async function isRootCaTrusted(caPemPath: string, caCerPath: string, commonName: string): Promise<boolean> {
    if (process.platform === 'darwin') {
        if (!existsSync(caPemPath)) {
            return false;
        }
        try {
            await runExecFile('/usr/bin/security', ['verify-cert', '-c', caPemPath]);
            return true;
        }
        catch {
            return false;
        }
    }

    if (process.platform === 'win32') {
        const certPath = existsSync(caCerPath) ? caCerPath : caPemPath;
        if (!existsSync(certPath)) {
            return false;
        }
        try {
            const script = `
$certPath = '${escapePowerShell(certPath)}'
$thumbprint = (Get-PfxCertificate $certPath).Thumbprint
$existing = Get-ChildItem Cert:\\CurrentUser\\Root | Where-Object { $_.Thumbprint -eq $thumbprint } | Select-Object -First 1
if ($null -ne $existing) { Write-Output 'trusted' }
`.trim();
            const out = await runExecFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]);
            return out.includes('trusted');
        }
        catch {
            // fallback by CN
            try {
                const out = await runExecFile('certutil.exe', ['-user', '-store', 'Root', commonName]);
                return out.includes(commonName);
            }
            catch {
                return false;
            }
        }
    }

    return false;
}

export type InstallRootCaOptions = {
    onBeforeInstall?: (platform: NodeJS.Platform, certPath: string) => void;
};

export async function installRootCa(
    caPemPath: string,
    caCerPath: string,
    commonName: string,
    options?: InstallRootCaOptions,
): Promise<{ alreadyTrusted: boolean }> {
    const trusted = await isRootCaTrusted(caPemPath, caCerPath, commonName);
    if (trusted) {
        return { alreadyTrusted: true };
    }

    if (process.platform === 'darwin') {
        options?.onBeforeInstall?.('darwin', caPemPath);
        const keychain = getMacLoginKeychainPath();
        await runExecFile('/usr/bin/security', [
            'add-trusted-cert',
            '-r',
            'trustRoot',
            '-k',
            keychain,
            caPemPath,
        ], 60000);
        return { alreadyTrusted: false };
    }

    if (process.platform === 'win32') {
        const certPath = existsSync(caCerPath) ? caCerPath : caPemPath;
        options?.onBeforeInstall?.('win32', certPath);
        await runExecFile('certutil.exe', ['-user', '-addstore', 'Root', certPath], {
            timeoutMs: 60000,
            windowsHide: false,
            timeoutHint: `安装根证书超时：Windows「安全性警告」确认弹窗未被点击或被后台拦截。请先双击 ${certPath} 安装到「当前用户 -> 受信任的根证书颁发机构」，再重新开始捕获`,
        });
        return { alreadyTrusted: false };
    }

    throw new Error(`当前平台（${process.platform}）不支持自动写入系统根证书库，请改用「手机扫码」或「粘贴/HAR提取」。`);
}

export async function uninstallRootCa(certsDir: string, caPemPath: string, commonName: string): Promise<{ removedFromStore: boolean; detail: string }> {
    let removedFromStore = false;
    const notes: string[] = [];

    if (process.platform === 'darwin') {
        if (existsSync(caPemPath)) {
            await runExecFile('/usr/bin/security', ['remove-trusted-cert', caPemPath], 30000).catch(() => undefined);
        }
        try {
            await runExecFile('/usr/bin/security', [
                'delete-certificate',
                '-c',
                commonName,
                getMacLoginKeychainPath(),
            ], 30000);
            removedFromStore = true;
            notes.push('已从 macOS 登录钥匙串移除根证书');
        }
        catch {
            notes.push('登录钥匙串中未发现残留证书（或已移除）');
        }
    }
    else if (process.platform === 'win32') {
        let certExistsInStore = false;
        try {
            const storeOut = await runExecFile('certutil.exe', ['-user', '-store', 'Root', commonName], 15000);
            certExistsInStore = storeOut.includes(commonName);
        }
        catch {
            certExistsInStore = false;
        }

        if (!certExistsInStore) {
            notes.push('Windows 证书库中未发现残留证书（或已移除）');
        }
        else {
            try {
                await runExecFile('certutil.exe', ['-user', '-delstore', 'Root', commonName], {
                    timeoutMs: 60000,
                    windowsHide: false,
                    timeoutHint: '卸载根证书超时：Windows 确认弹窗未被点击或被后台拦截。请重试并在弹窗中点击「是」，或按 Win+R 运行 certmgr.msc 在「受信任的根证书颁发机构」中手动删除',
                });
                removedFromStore = true;
                notes.push('已从 Windows 当前用户根证书库卸载');
            }
            catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                notes.push(`Windows 根证书库卸载未完成（${msg}）`);
            }
        }
    }
    else {
        notes.push('已清理本地缓存证书');
    }

    await rm(certsDir, { recursive: true, force: true }).catch(() => undefined);
    notes.push('已清理 .runtime/certs 本地证书文件');
    return {
        removedFromStore,
        detail: notes.join('；'),
    };
}
