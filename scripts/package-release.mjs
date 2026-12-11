import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const pkg = JSON.parse(await readFile(path.join(projectRoot, 'package.json'), 'utf8'));
const version = pkg.version || '2.0.0';

const releaseDir = path.join(projectRoot, '.runtime', 'release-dist');
const bundleName = `csuft-pingan-daka-v${version}-prebuilt`;
const stageDir = path.join(releaseDir, bundleName);

await rm(releaseDir, { recursive: true, force: true });
await mkdir(stageDir, { recursive: true });

// 1. Verify precompiled outputs exist
for (const required of ['out/server.js', 'web/dist/index.html']) {
    if (!existsSync(path.join(projectRoot, required))) {
        throw new Error(`缺少预编译产物 ${required}，请先运行后端与前端构建。`);
    }
}

// 2. Copy static runtime files (strictly excluding .env, .codex-tools, .runtime, 总日志, personal plists)
const copyFiles = [
    'package.json',
    'LICENSE',
    'readme.md',
    '一键启动.bat',
    '一键启动.command',
    'run-csuft-unsafe-dorm.cmd',
    'run-csuft-unsafe-dorm.ps1',
];

function normalizeLineEndings(content, eol) {
    return content.replace(/\r\n|\r|\n/g, eol);
}

for (const rel of copyFiles) {
    const src = path.join(projectRoot, rel);
    const dest = path.join(stageDir, rel);
    if (!existsSync(src)) {
        continue;
    }
    if (rel.endsWith('.bat') || rel.endsWith('.cmd')) {
        // Windows cmd.exe with chcp 65001 miscalculates line offsets on LF batch files
        const text = await readFile(src, 'utf8');
        await writeFile(dest, normalizeLineEndings(text, '\r\n'), 'utf8');
    }
    else if (rel.endsWith('.command') || rel.endsWith('.sh')) {
        const text = await readFile(src, 'utf8');
        await writeFile(dest, normalizeLineEndings(text, '\n'), 'utf8');
    }
    else {
        await cp(src, dest);
    }
}
await chmod(path.join(stageDir, '一键启动.command'), 0o755).catch(() => undefined);

await cp(path.join(projectRoot, 'out'), path.join(stageDir, 'out'), {
    recursive: true,
    filter: (src) => !src.includes(`${path.sep}tests`),
});
await cp(path.join(projectRoot, 'web', 'dist'), path.join(stageDir, 'web', 'dist'), { recursive: true });
await cp(path.join(projectRoot, 'scripts'), path.join(stageDir, 'scripts'), { recursive: true });
await cp(path.join(projectRoot, 'docs'), path.join(stageDir, 'docs'), {
    recursive: true,
    filter: (src) => !src.endsWith('.gif') && !src.endsWith('.mp4'),
});
await mkdir(path.join(stageDir, 'src'), { recursive: true });
await cp(path.join(projectRoot, 'src', 'mitm_openid_addon.py'), path.join(stageDir, 'src', 'mitm_openid_addon.py'));

// Copy launchd structure without per-machine plists or logs
await mkdir(path.join(stageDir, 'automation', 'launchd', 'jobs'), { recursive: true });
await mkdir(path.join(stageDir, 'automation', 'launchd', 'logs'), { recursive: true });
await mkdir(path.join(stageDir, 'automation', 'launchd', 'archive'), { recursive: true });
await cp(path.join(projectRoot, 'automation', 'launchd', 'README.md'), path.join(stageDir, 'automation', 'launchd', 'README.md'));
await cp(path.join(projectRoot, 'automation', 'launchd', 'manifest.json'), path.join(stageDir, 'automation', 'launchd', 'manifest.json'));
await cp(path.join(projectRoot, 'automation', 'launchd', 'templates'), path.join(stageDir, 'automation', 'launchd', 'templates'), { recursive: true });

// 3. Copy ONLY pure-JS production runtime dependencies (axios, dotenv, node-cron, ws + transitive deps)
const runtimeRootPkgs = ['axios', 'dotenv', 'node-cron', 'ws'];
const visited = new Set();
const rootNodeModules = path.join(projectRoot, 'node_modules');
const destNodeModules = path.join(stageDir, 'node_modules');
await mkdir(destNodeModules, { recursive: true });

async function collectDeps(pkgName) {
    if (visited.has(pkgName)) return;
    const pkgDir = path.join(rootNodeModules, pkgName);
    const pkgJsonPath = path.join(pkgDir, 'package.json');
    if (!existsSync(pkgJsonPath)) return;
    visited.add(pkgName);

    const destDir = path.join(destNodeModules, pkgName);
    await mkdir(path.dirname(destDir), { recursive: true });
    await cp(pkgDir, destDir, {
        recursive: true,
        filter: (src) => !src.endsWith('.map') && !src.includes(`${path.sep}.bin`),
    });

    const meta = JSON.parse(await readFile(pkgJsonPath, 'utf8'));
    for (const dep of Object.keys(meta.dependencies || {})) {
        await collectDeps(dep);
    }
}

for (const name of runtimeRootPkgs) {
    await collectDeps(name);
}

// 4. Privacy & hygiene check on staged directory
const forbiddenNames = ['.env', '.codex-tools', '.runtime', '总日志', '.DS_Store', '.workbuddy'];
async function auditStage(dir) {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
        if (forbiddenNames.includes(entry.name) || entry.name.endsWith('.plist') && dir.endsWith(`${path.sep}jobs`)) {
            throw new Error(`发布包卫生校验失败：发现敏感或本机文件 ${path.join(dir, entry.name)}`);
        }
        if (entry.isDirectory()) {
            await auditStage(path.join(dir, entry.name));
        }
        else if (entry.name.endsWith('.bat') || entry.name.endsWith('.cmd')) {
            const raw = await readFile(path.join(dir, entry.name));
            for (let i = 0; i < raw.length; i++) {
                if (raw[i] === 0x0a && (i === 0 || raw[i - 1] !== 0x0d)) {
                    throw new Error(`发布包换行校验失败：Windows 批处理文件 ${entry.name} 包含非 CRLF 换行符`);
                }
            }
        }
    }
}
await auditStage(stageDir);

// 5. Build .zip and .tar.gz + SHA256SUMS.txt
const zipPath = path.join(releaseDir, `${bundleName}.zip`);
const tarPath = path.join(releaseDir, `${bundleName}.tar.gz`);

execFileSync('zip', ['-qr', zipPath, bundleName], { cwd: releaseDir });
execFileSync('tar', ['-czf', tarPath, bundleName], { cwd: releaseDir });

async function sha256File(filePath) {
    const buf = await readFile(filePath);
    return createHash('sha256').update(buf).digest('hex');
}

const checksumLines = [
    `${await sha256File(zipPath)}  ${path.basename(zipPath)}`,
    `${await sha256File(tarPath)}  ${path.basename(tarPath)}`,
];
const shaPath = path.join(releaseDir, 'SHA256SUMS.txt');
await writeFile(shaPath, `${checksumLines.join('\n')}\n`, 'utf8');

console.log('Packaged release assets:');
for (const line of checksumLines) {
    console.log(' ', line);
}
console.log('Bundled pure-JS runtime packages:', Array.from(visited).sort().join(', '));
