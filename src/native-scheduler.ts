import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { decodeCommandOutput } from './capture/cert-trust.js';

export type NativeSchedulerDriver = 'launchd' | 'schtasks';

export const MACOS_SCHEDULE_LABEL = 'com.csuft.pingan-daka.schedule';
export const WINDOWS_SCHEDULE_TASK_NAME = 'CSUFT-Pingan-Daka-Schedule';

type CommandResult = {
    stdout: string;
    stderr: string;
    code: number;
};

type CommandOptions = {
    env?: NodeJS.ProcessEnv;
    allowFailure?: boolean;
};

type NativeScheduleOptions = {
    platform?: NodeJS.Platform;
    projectRoot?: string;
    homeDir?: string;
    nodePath?: string;
    uid?: number;
    taskName?: string;
};

export type ScheduleInvocation = {
    command: string;
    args: string[];
};

export type NativeScheduleInstallResult = {
    driver: NativeSchedulerDriver;
    label: string;
    location: string;
};

export type NativeScheduleStatus = {
    installed: boolean;
    detail: string | null;
};

export function getProjectRuntimeDirectories(projectRoot: string) {
    const runtimeRoot = path.join(projectRoot, '.runtime');
    return {
        runtimeRoot,
        temp: path.join(runtimeRoot, 'tmp'),
        cache: path.join(runtimeRoot, 'cache'),
        npmCache: path.join(runtimeRoot, 'npm-cache'),
        pipCache: path.join(runtimeRoot, 'pip-cache'),
        pythonBytecode: path.join(runtimeRoot, 'pycache'),
        logs: path.join(runtimeRoot, 'logs'),
    };
}

export async function ensureProjectRuntimeDirectories(projectRoot: string) {
    const directories = getProjectRuntimeDirectories(projectRoot);
    await Promise.all(Object.values(directories).map((directory) => mkdir(directory, { recursive: true })));
    return directories;
}

export function getLaunchdLayout(projectRoot: string) {
    const root = path.join(projectRoot, 'automation', 'launchd');
    return {
        root,
        jobs: path.join(root, 'jobs'),
        logs: path.join(root, 'logs'),
        archive: path.join(root, 'archive'),
        templates: path.join(root, 'templates'),
    };
}

export async function ensureLaunchdLayout(projectRoot: string) {
    const layout = getLaunchdLayout(projectRoot);
    await Promise.all([
        mkdir(layout.jobs, { recursive: true }),
        mkdir(layout.logs, { recursive: true }),
        mkdir(layout.archive, { recursive: true }),
        mkdir(layout.templates, { recursive: true }),
    ]);
    return layout;
}

function commandFailure(command: string, args: string[], result: CommandResult) {
    const detail = [result.stderr, result.stdout].map((value) => value.trim()).filter(Boolean).join('\n');
    return new Error(`${command} ${args.join(' ')} failed with exit code ${result.code}${detail ? `: ${detail}` : ''}`);
}

async function runCommand(command: string, args: string[], options: CommandOptions = {}): Promise<CommandResult> {
    return await new Promise((resolve, reject) => {
        const child = spawn(command, args, {
            env: options.env ?? process.env,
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
        child.once('error', reject);
        child.once('close', (code) => {
            const result = {
                stdout: decodeCommandOutput(Buffer.concat(stdoutChunks)),
                stderr: decodeCommandOutput(Buffer.concat(stderrChunks)),
                code: code ?? 1,
            };
            if (result.code === 0 || options.allowFailure) {
                resolve(result);
                return;
            }

            reject(commandFailure(command, args, result));
        });
    });
}

function xmlEscape(value: string) {
    return value
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&apos;');
}

export function quoteWindowsArgument(value: string) {
    if (!/[\s"]/.test(value)) {
        return value;
    }

    return `"${value.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/g, '$1$1')}"`;
}

function getDefaultProjectRoot() {
    return process.cwd();
}

function getDefaultHomeDir() {
    return os.homedir();
}

function getDefaultUid() {
    return process.getuid?.() ?? 501;
}

export function getPreferredNodePath(projectRoot: string) {
    const projectNode = path.join(projectRoot, '.runtime', 'node', 'bin', process.platform === 'win32' ? 'node.exe' : 'node');
    return existsSync(projectNode) ? projectNode : process.execPath;
}

export function getNativeSchedulerDriver(platform: NodeJS.Platform = process.platform): NativeSchedulerDriver | null {
    if (platform === 'darwin') {
        return 'launchd';
    }

    if (platform === 'win32') {
        return 'schtasks';
    }

    return null;
}

export function resolveScheduleInvocation(
    projectRoot = getDefaultProjectRoot(),
    nodePath = process.execPath,
    runnerName: 'schedule-runner' | 'launchd-entry' = 'schedule-runner',
): ScheduleInvocation {
    const tsxCli = path.join(projectRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');
    const sourceRunner = path.join(projectRoot, 'src', 'scripts', `${runnerName}.ts`);

    if (existsSync(tsxCli) && existsSync(sourceRunner)) {
        return {
            command: nodePath,
            args: [tsxCli, sourceRunner],
        };
    }

    const compiledRunner = path.join(projectRoot, 'out', 'scripts', `${runnerName}.js`);
    if (existsSync(compiledRunner)) {
        return {
            command: nodePath,
            args: [compiledRunner],
        };
    }

    throw new Error('找不到定时任务执行入口。请先运行 npm install 和 npm run build，然后重新保存定时任务。');
}

export function computeSystemLocalTriggerTime(time: string, from = new Date()) {
    const [hours, minutes] = time.split(':').map(Number);
    const dateFormatter = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Shanghai',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    });
    const parts = Object.fromEntries(dateFormatter.formatToParts(from).map((part) => [part.type, part.value]));
    const desiredInstant = new Date(`${parts.year}-${parts.month}-${parts.day}T${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:00+08:00`);

    return {
        hour: desiredInstant.getHours(),
        minute: desiredInstant.getMinutes(),
    };
}

export function buildLaunchAgentPlist(options: {
    label: string;
    invocation: ScheduleInvocation;
    workingDirectory: string;
    hour: number;
    minute: number;
    stdoutPath: string;
    stderrPath: string;
    nodePath: string;
}) {
    const args = [options.invocation.command, ...options.invocation.args];
    const programArguments = args.map((arg) => `        <string>${xmlEscape(arg)}</string>`).join('\n');
    const launchPath = [
        path.dirname(options.nodePath),
        '/opt/homebrew/bin',
        '/usr/local/bin',
        '/usr/bin',
        '/bin',
        '/usr/sbin',
        '/sbin',
    ].filter(Boolean).join(':');
    const runtime = getProjectRuntimeDirectories(options.workingDirectory);
    const environmentEntries = {
        TZ: 'Asia/Shanghai',
        PATH: launchPath,
        CSUFT_RUNTIME_ROOT: runtime.runtimeRoot,
        TMPDIR: runtime.temp,
        TMP: runtime.temp,
        TEMP: runtime.temp,
        XDG_CACHE_HOME: runtime.cache,
        npm_config_cache: runtime.npmCache,
        PIP_CACHE_DIR: runtime.pipCache,
        PYTHONPYCACHEPREFIX: runtime.pythonBytecode,
        CSUFT_LAUNCHD_LABEL: options.label,
        CSUFT_LAUNCHD_LOG_DIR: path.dirname(options.stdoutPath),
    };
    const environmentVariables = Object.entries(environmentEntries)
        .map(([key, value]) => `        <key>${xmlEscape(key)}</key>\n        <string>${xmlEscape(value)}</string>`)
        .join('\n');

    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>${xmlEscape(options.label)}</string>
    <key>ProgramArguments</key>
    <array>
${programArguments}
    </array>
    <key>WorkingDirectory</key>
    <string>${xmlEscape(options.workingDirectory)}</string>
    <key>EnvironmentVariables</key>
    <dict>
${environmentVariables}
    </dict>
    <key>StartCalendarInterval</key>
    <dict>
        <key>Hour</key>
        <integer>${options.hour}</integer>
        <key>Minute</key>
        <integer>${options.minute}</integer>
    </dict>
    <key>StandardOutPath</key>
    <string>/dev/null</string>
    <key>StandardErrorPath</key>
    <string>/dev/null</string>
    <key>ProcessType</key>
    <string>Background</string>
</dict>
</plist>
`;
}

export function buildWindowsInstallScript() {
    return `
$ErrorActionPreference = 'Stop'
$action = New-ScheduledTaskAction -Execute $env:CSUFT_NODE_PATH -Argument $env:CSUFT_RUNNER_ARGS -WorkingDirectory $env:CSUFT_PROJECT_ROOT
$trigger = New-ScheduledTaskTrigger -Daily -At $env:CSUFT_LOCAL_TIME
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 5) -ExecutionTimeLimit (New-TimeSpan -Hours 1) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $env:CSUFT_TASK_NAME -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description '中南林业科技大学平安打卡自动任务' -Force | Out-Null
Write-Output 'installed'
`.trim();
}

export function buildWindowsUninstallScript() {
    return `
$ErrorActionPreference = 'Stop'
$task = Get-ScheduledTask -TaskName $env:CSUFT_TASK_NAME -ErrorAction SilentlyContinue
if ($null -ne $task) {
    Unregister-ScheduledTask -TaskName $env:CSUFT_TASK_NAME -Confirm:$false
}
Write-Output 'removed'
`.trim();
}

export function buildWindowsStatusScript() {
    return `
$ErrorActionPreference = 'Stop'
$task = Get-ScheduledTask -TaskName $env:CSUFT_TASK_NAME -ErrorAction SilentlyContinue
if ($null -eq $task) {
    Write-Output '{"installed":false}'
    exit 0
}
$info = Get-ScheduledTaskInfo -TaskName $env:CSUFT_TASK_NAME
$lastRunTime = $null
$nextRunTime = $null
if ($null -ne $info.LastRunTime -and $info.LastRunTime -ne [datetime]::MinValue) { $lastRunTime = $info.LastRunTime.ToString('o') }
if ($null -ne $info.NextRunTime -and $info.NextRunTime -ne [datetime]::MinValue) { $nextRunTime = $info.NextRunTime.ToString('o') }
[pscustomobject]@{
    installed = $true
    state = [string]$task.State
    lastRunTime = $lastRunTime
    nextRunTime = $nextRunTime
    lastTaskResult = $info.LastTaskResult
} | ConvertTo-Json -Compress
`.trim();
}

async function runPowerShell(script: string, env: NodeJS.ProcessEnv, allowFailure = false) {
    return await runCommand('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], {
        env,
        allowFailure,
    });
}

function getMacPlistPath(homeDir: string, label: string) {
    return path.join(homeDir, 'Library', 'LaunchAgents', `${label}.plist`);
}

function getLaunchctlDomain(uid: number) {
    return `gui/${uid}`;
}

async function stopMacSchedule(domain: string, label: string, plistPaths: string[]) {
    const attempts: Array<{ command: string; args: string[] }> = [];
    attempts.push({ command: 'launchctl', args: ['bootout', `${domain}/${label}`] });
    for (const plistPath of Array.from(new Set(plistPaths))) {
        if (existsSync(plistPath)) {
            attempts.push({ command: 'launchctl', args: ['bootout', domain, plistPath] });
        }
    }
    for (const plistPath of Array.from(new Set(plistPaths))) {
        if (existsSync(plistPath)) {
            attempts.push({ command: 'launchctl', args: ['unload', '-w', plistPath] });
        }
    }

    const details: string[] = [];
    for (const attempt of attempts) {
        const result = await runCommand(attempt.command, attempt.args, { allowFailure: true });
        if (result.code === 0) {
            return;
        }
        details.push([result.stderr, result.stdout].map((value) => value.trim()).filter(Boolean).join(' '));
    }

    const status = await runCommand('launchctl', ['print', `${domain}/${label}`], { allowFailure: true });
    if (status.code !== 0) {
        return;
    }

    throw new Error(`macOS LaunchAgent 仍处于加载状态${details.filter(Boolean).length > 0 ? `：${details.filter(Boolean).join('\n')}` : '。'}`);
}

async function removeWindowsTask(taskName: string) {
    const env: NodeJS.ProcessEnv = {
        ...process.env,
        CSUFT_TASK_NAME: taskName,
    };
    const removal = await runPowerShell(buildWindowsUninstallScript(), env, true);
    const status = await runPowerShell(buildWindowsStatusScript(), env, true);

    if (status.code !== 0) {
        throw new Error(`无法确认 Windows 任务 ${taskName} 是否已移除：${status.stderr.trim() || status.stdout.trim()}`);
    }

    try {
        const parsed = JSON.parse(status.stdout.trim()) as NativeScheduleStatus;
        if (parsed.installed) {
            throw new Error(`Windows 任务 ${taskName} 仍然存在${removal.stderr.trim() ? `：${removal.stderr.trim()}` : '。'}`);
        }
    }
    catch (error) {
        if (error instanceof Error && error.message.includes('仍然存在')) {
            throw error;
        }
        throw new Error(`无法确认 Windows 任务 ${taskName} 是否已移除：${status.stdout.trim()}`);
    }
}

export async function installNativeSchedule(
    config: { time: string },
    options: NativeScheduleOptions = {},
): Promise<NativeScheduleInstallResult> {
    const platform = options.platform ?? process.platform;
    const projectRoot = path.resolve(options.projectRoot ?? getDefaultProjectRoot());
    const homeDir = path.resolve(options.homeDir ?? getDefaultHomeDir());
    const nodePath = path.resolve(options.nodePath ?? getPreferredNodePath(projectRoot));
    const invocation = resolveScheduleInvocation(
        projectRoot,
        nodePath,
        platform === 'darwin' ? 'launchd-entry' : 'schedule-runner',
    );
    await ensureProjectRuntimeDirectories(projectRoot);
    const toolHome = path.join(projectRoot, '.codex-tools');
    await mkdir(toolHome, { recursive: true });

    if (platform === 'darwin') {
        const label = options.taskName ?? MACOS_SCHEDULE_LABEL;
        const plistPath = getMacPlistPath(homeDir, label);
        const launchd = await ensureLaunchdLayout(projectRoot);
        const canonicalPlistPath = path.join(launchd.jobs, `${label}.plist`);
        const stdoutPath = path.join(launchd.logs, `${label}.out.log`);
        const stderrPath = path.join(launchd.logs, `${label}.err.log`);
        const trigger = computeSystemLocalTriggerTime(config.time);
        const plist = buildLaunchAgentPlist({
            label,
            invocation,
            workingDirectory: projectRoot,
            hour: trigger.hour,
            minute: trigger.minute,
            stdoutPath,
            stderrPath,
            nodePath,
        });
        const domain = getLaunchctlDomain(options.uid ?? getDefaultUid());

        await mkdir(path.dirname(plistPath), { recursive: true });
        await stopMacSchedule(domain, label, [plistPath]);
        await writeFile(canonicalPlistPath, plist, 'utf8');
        await writeFile(plistPath, plist, 'utf8');

        const bootstrap = await runCommand('launchctl', ['bootstrap', domain, plistPath], { allowFailure: true });
        if (bootstrap.code !== 0) {
            const load = await runCommand('launchctl', ['load', '-w', plistPath], { allowFailure: true });
            const status = await getNativeScheduleStatus({ platform, homeDir, uid: options.uid, taskName: label });
            if (load.code !== 0 || !status.installed) {
                const detail = [bootstrap.stderr, bootstrap.stdout, load.stderr, load.stdout]
                    .map((value) => value.trim())
                    .filter(Boolean)
                    .join('\n');
                throw new Error(`无法加载 macOS LaunchAgent${detail ? `：${detail}` : '。'}`);
            }
        }

        return {
            driver: 'launchd',
            label,
            location: plistPath,
        };
    }

    if (platform === 'win32') {
        const taskName = options.taskName ?? WINDOWS_SCHEDULE_TASK_NAME;
        const trigger = computeSystemLocalTriggerTime(config.time);
        const localTime = `${String(trigger.hour).padStart(2, '0')}:${String(trigger.minute).padStart(2, '0')}`;
        const runnerArgs = invocation.args.map(quoteWindowsArgument).join(' ');
        const env: NodeJS.ProcessEnv = {
            ...process.env,
            CSUFT_NODE_PATH: invocation.command,
            CSUFT_RUNNER_ARGS: runnerArgs,
            CSUFT_PROJECT_ROOT: projectRoot,
            CSUFT_LOCAL_TIME: localTime,
            CSUFT_TASK_NAME: taskName,
        };

        await removeWindowsTask(taskName);
        await runPowerShell(buildWindowsInstallScript(), env);
        const status = await runPowerShell(buildWindowsStatusScript(), env);
        const parsed = JSON.parse(status.stdout.trim()) as NativeScheduleStatus;
        if (!parsed.installed) {
            throw new Error(`Windows 任务 ${taskName} 注册后未找到。`);
        }

        return {
            driver: 'schtasks',
            label: taskName,
            location: `Task Scheduler\\${taskName}`,
        };
    }

    throw new Error(`当前系统 ${platform} 不支持原生定时任务。`);
}

export async function uninstallNativeSchedule(options: NativeScheduleOptions = {}) {
    const platform = options.platform ?? process.platform;
    const homeDir = path.resolve(options.homeDir ?? getDefaultHomeDir());

    if (platform === 'darwin') {
        const label = options.taskName ?? MACOS_SCHEDULE_LABEL;
        const plistPath = getMacPlistPath(homeDir, label);
        const domain = getLaunchctlDomain(options.uid ?? getDefaultUid());
        await stopMacSchedule(domain, label, [plistPath]);
        await rm(plistPath, { force: true });
        return;
    }

    if (platform === 'win32') {
        const taskName = options.taskName ?? WINDOWS_SCHEDULE_TASK_NAME;
        await removeWindowsTask(taskName);
        return;
    }

}

export async function getNativeScheduleStatus(options: NativeScheduleOptions = {}): Promise<NativeScheduleStatus> {
    const platform = options.platform ?? process.platform;

    if (platform === 'darwin') {
        const label = options.taskName ?? MACOS_SCHEDULE_LABEL;
        const domain = getLaunchctlDomain(options.uid ?? getDefaultUid());
        const result = await runCommand('launchctl', ['print', `${domain}/${label}`], { allowFailure: true });
        return {
            installed: result.code === 0,
            detail: result.code === 0 ? result.stdout.trim() : result.stderr.trim() || null,
        };
    }

    if (platform === 'win32') {
        const taskName = options.taskName ?? WINDOWS_SCHEDULE_TASK_NAME;
        const result = await runPowerShell(buildWindowsStatusScript(), {
            ...process.env,
            CSUFT_TASK_NAME: taskName,
        }, true);
        if (result.code !== 0) {
            return { installed: false, detail: result.stderr.trim() || result.stdout.trim() || null };
        }

        try {
            return JSON.parse(result.stdout.trim()) as NativeScheduleStatus;
        }
        catch {
            return { installed: false, detail: result.stdout.trim() || result.stderr.trim() || null };
        }
    }

    return { installed: false, detail: null };
}

