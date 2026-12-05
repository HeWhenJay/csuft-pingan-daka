import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

const projectRoot = path.resolve(import.meta.dirname, '..');
const launchdRoot = path.join(projectRoot, 'automation', 'launchd');
const jobsDir = path.join(launchdRoot, 'jobs');
const logsDir = path.join(launchdRoot, 'logs');
const manifestPath = path.join(launchdRoot, 'manifest.json');
const systemDirectory = path.join(os.homedir(), 'Library', 'LaunchAgents');
const errors = [];
const protectedProjectDirectories = ['Desktop', 'Documents', 'Downloads']
    .map((name) => path.join(os.homedir(), name));
if (protectedProjectDirectories.some((directory) => isWithin(directory, projectRoot))) {
    errors.push(`项目位于 macOS 受保护目录 ${projectRoot}；LaunchAgent 可能无法读取，请移动到 ~/Projects 等普通目录后重新安装`);
}

for (const directory of [launchdRoot, jobsDir, logsDir]) {
    if (!existsSync(directory)) {
        errors.push(`缺少目录：${path.relative(projectRoot, directory)}`);
    }
}

let manifest;
try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
}
catch (error) {
    console.error(`无法读取 manifest.json：${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
}

function decodeXml(value) {
    return value
        .replaceAll('&apos;', "'")
        .replaceAll('&quot;', '"')
        .replaceAll('&gt;', '>')
        .replaceAll('&lt;', '<')
        .replaceAll('&amp;', '&');
}

function getPlistString(plistText, key) {
    const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = plistText.match(new RegExp(`<key>${escapedKey}</key>\\s*<string>([\\s\\S]*?)</string>`));
    return match ? decodeXml(match[1].trim()) : null;
}

function getPlistStringArray(plistText, key) {
    const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = plistText.match(new RegExp(`<key>${escapedKey}</key>\\s*<array>([\\s\\S]*?)</array>`));
    if (!match) {
        return [];
    }

    return Array.from(match[1].matchAll(/<string>([\s\S]*?)<\/string>/g), (item) => decodeXml(item[1].trim()));
}

function isWithin(parent, candidate) {
    const relative = path.relative(parent, candidate);
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function isStandardSystemPath(candidate) {
    return ['/usr', '/bin', '/sbin', '/opt', '/Applications', '/System', '/dev']
        .some((root) => isWithin(root, candidate));
}

function checkProjectPlist(source, label, plistText) {
    const workingDirectory = getPlistString(plistText, 'WorkingDirectory');
    if (!workingDirectory) {
        errors.push(`${source} ${label} 缺少 WorkingDirectory`);
    }
    else if (path.resolve(workingDirectory) !== projectRoot) {
        errors.push(`${source} ${label} 的 WorkingDirectory 仍指向 ${workingDirectory}，当前项目目录是 ${projectRoot}`);
    }

    const programArguments = getPlistStringArray(plistText, 'ProgramArguments');
    if (programArguments.length === 0) {
        errors.push(`${source} ${label} 缺少 ProgramArguments`);
    }
    else {
        const executable = path.resolve(programArguments[0]);
        if (!isWithin(projectRoot, executable)) {
            errors.push(`${source} ${label} 的可执行文件不在项目内：${executable}；请重新安装 LaunchAgent`);
        }
        else if (!existsSync(executable)) {
            errors.push(`${source} ${label} 的可执行文件不存在：${executable}`);
        }

        for (const argument of programArguments.slice(1)) {
            if (!path.isAbsolute(argument) || isStandardSystemPath(argument)) {
                continue;
            }
            const absoluteArgument = path.resolve(argument);
            if (!isWithin(projectRoot, absoluteArgument)) {
                errors.push(`${source} ${label} 的参数仍引用项目外路径：${absoluteArgument}`);
            }
            else if (!existsSync(absoluteArgument)) {
                errors.push(`${source} ${label} 的参数文件不存在：${absoluteArgument}`);
            }
        }
    }

    const runtimeKeys = [
        'CSUFT_RUNTIME_ROOT',
        'TMPDIR',
        'TMP',
        'TEMP',
        'XDG_CACHE_HOME',
        'npm_config_cache',
        'PIP_CACHE_DIR',
        'PYTHONPYCACHEPREFIX',
        'CSUFT_LAUNCHD_LOG_DIR',
    ];
    for (const key of runtimeKeys) {
        const value = getPlistString(plistText, key);
        if (!value) {
            errors.push(`${source} ${label} 缺少环境变量 ${key}`);
            continue;
        }
        const absoluteValue = path.resolve(value);
        if (!isWithin(projectRoot, absoluteValue)) {
            errors.push(`${source} ${label} 的 ${key} 仍指向项目外：${absoluteValue}`);
        }
    }
}

const namespace = String(manifest.namespace ?? '');
if (!/^com\.[a-z0-9.-]+$/.test(namespace)) {
    errors.push(`manifest.namespace 不规范：${namespace || '(空)'}`);
}

const manifestJobs = manifest.jobs ?? {};
const canonicalLabels = new Set();
const plistFiles = existsSync(jobsDir)
    ? readdirSync(jobsDir).filter((name) => name.endsWith('.plist')).sort()
    : [];

for (const fileName of plistFiles) {
    const label = fileName.slice(0, -'.plist'.length);
    const filePath = path.join(jobsDir, fileName);
    const plistText = readFileSync(filePath, 'utf8');
    const labelMatch = plistText.match(/<key>Label<\/key>\s*<string>([^<]+)<\/string>/);
    if (!labelMatch) {
        errors.push(`plist 缺少 Label：${fileName}`);
    }
    else if (labelMatch[1] !== label) {
        errors.push(`文件名与 plist Label 不一致：${fileName} -> ${labelMatch[1]}`);
    }
    canonicalLabels.add(label);
    if (namespace && !label.startsWith(`${namespace}.`)) {
        errors.push(`任务未使用统一命名空间：${fileName}`);
    }
    if (!/^[a-z0-9.-]+$/.test(label)) {
        errors.push(`任务 Label 只能包含小写字母、数字、点和连字符：${label}`);
    }
    if (!manifestJobs[label]) {
        errors.push(`任务未登记到 manifest.json：${label}`);
    }
    checkProjectPlist('标准文件', label, plistText);
}

for (const [label, entry] of Object.entries(manifestJobs)) {
    if (!canonicalLabels.has(label)) {
        errors.push(`manifest 登记了不存在的任务：${label}`);
    }
    for (const key of ['canonicalFile', 'stdout', 'stderr']) {
        const relativePath = entry?.[key];
        if (typeof relativePath !== 'string' || relativePath.length === 0) {
            errors.push(`${label} 的 ${key} 未配置`);
            continue;
        }
        const absolutePath = path.join(launchdRoot, relativePath);
        if (key === 'canonicalFile' ? !existsSync(absolutePath) : !existsSync(path.dirname(absolutePath))) {
            errors.push(`${label} 的 ${key} 路径不存在：${relativePath}`);
        }
    }
}

const installedLabels = new Set();
if (namespace && existsSync(systemDirectory)) {
    const installed = readdirSync(systemDirectory)
        .filter((name) => name.startsWith(`${namespace}.`) && name.endsWith('.plist'))
        .map((name) => name.slice(0, -'.plist'.length));
    for (const label of installed) {
        installedLabels.add(label);
        if (!manifestJobs[label]) {
            errors.push(`系统目录存在未登记任务：${label}`);
        }
        const canonicalPath = path.join(jobsDir, `${label}.plist`);
        const installedPath = path.join(systemDirectory, `${label}.plist`);
        const installedText = readFileSync(installedPath, 'utf8');
        checkProjectPlist('安装副本', label, installedText);
        if (existsSync(canonicalPath) && readFileSync(canonicalPath, 'utf8') !== installedText) {
            errors.push(`安装副本与标准文件不一致：${label}`);
        }
    }
}

for (const label of canonicalLabels) {
    if (!installedLabels.has(label)) {
        errors.push(`标准文件尚未安装到系统目录：${label}`);
    }
    if (process.platform === 'darwin') {
        const result = spawnSync('launchctl', ['print', `gui/${process.getuid?.() ?? 501}/${label}`], { encoding: 'utf8' });
        if (result.status !== 0) {
            errors.push(`LaunchAgent 尚未加载：${label}`);
        }
    }
}

if (errors.length > 0) {
    console.error('LaunchAgent 目录与路径检查失败：');
    for (const error of errors) {
        console.error(`- ${error}`);
    }
    process.exit(1);
}

console.log(`LaunchAgent 目录与路径检查通过：${plistFiles.length} 个任务，命名空间 ${namespace}`);
