import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { spawnSync } from 'node:child_process';

const projectRoot = path.resolve(import.meta.dirname, '..');
const label = 'com.csuft.pingan-daka.web';
const launchdRoot = path.join(projectRoot, 'automation', 'launchd');
const jobsDir = path.join(launchdRoot, 'jobs');
const logsDir = path.join(launchdRoot, 'logs');
const manifestPath = path.join(launchdRoot, 'manifest.json');
const runtimeRoot = path.join(projectRoot, '.runtime');
const runtimeNodeDir = path.join(runtimeRoot, 'node', 'bin');
const runtimeNode = path.join(runtimeNodeDir, 'node');
const entryPath = path.join(projectRoot, 'out', 'scripts', 'web-service-entry.js');
const serverPath = path.join(projectRoot, 'out', 'server.js');
const webIndexPath = path.join(projectRoot, 'web', 'dist', 'index.html');
const canonicalPath = path.join(jobsDir, `${label}.plist`);
const installedPath = path.join(os.homedir(), 'Library', 'LaunchAgents', `${label}.plist`);

if (process.platform !== 'darwin') {
    console.error('该安装程序仅适用于 macOS。');
    process.exit(1);
}

for (const requiredPath of [entryPath, serverPath, webIndexPath]) {
    if (!existsSync(requiredPath)) {
        console.error(`缺少构建产物：${path.relative(projectRoot, requiredPath)}。请先运行 npm run build 和 npm run build:web。`);
        process.exit(1);
    }
}

for (const directory of [jobsDir, logsDir, runtimeNodeDir, path.dirname(installedPath)]) {
    mkdirSync(directory, { recursive: true });
}

if (!existsSync(runtimeNode) || statSync(runtimeNode).size !== statSync(process.execPath).size) {
    copyFileSync(process.execPath, runtimeNode);
    chmodSync(runtimeNode, 0o755);
}

function xmlEscape(value) {
    return String(value)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&apos;');
}

const environment = {
    PATH: `${runtimeNodeDir}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`,
    TZ: 'Asia/Shanghai',
    PORT: '3001',
    NODE_ENV: 'production',
    CSUFT_RUNTIME_ROOT: runtimeRoot,
    CSUFT_LAUNCHD_LABEL: label,
    CSUFT_LAUNCHD_LOG_DIR: logsDir,
    TMPDIR: path.join(runtimeRoot, 'tmp'),
    TMP: path.join(runtimeRoot, 'tmp'),
    TEMP: path.join(runtimeRoot, 'tmp'),
    XDG_CACHE_HOME: path.join(runtimeRoot, 'cache'),
    npm_config_cache: path.join(runtimeRoot, 'npm-cache'),
    PIP_CACHE_DIR: path.join(runtimeRoot, 'pip-cache'),
    PYTHONPYCACHEPREFIX: path.join(runtimeRoot, 'pycache'),
};
const environmentXml = Object.entries(environment)
    .map(([key, value]) => `        <key>${xmlEscape(key)}</key>\n        <string>${xmlEscape(value)}</string>`)
    .join('\n');

const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>${label}</string>
    <key>ProgramArguments</key>
    <array>
        <string>${xmlEscape(runtimeNode)}</string>
        <string>${xmlEscape(entryPath)}</string>
    </array>
    <key>WorkingDirectory</key>
    <string>${xmlEscape(projectRoot)}</string>
    <key>EnvironmentVariables</key>
    <dict>
${environmentXml}
    </dict>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>ThrottleInterval</key>
    <integer>10</integer>
    <key>ProcessType</key>
    <string>Interactive</string>
    <key>StandardOutPath</key>
    <string>/dev/null</string>
    <key>StandardErrorPath</key>
    <string>/dev/null</string>
</dict>
</plist>
`;

writeFileSync(canonicalPath, plist, 'utf8');
writeFileSync(installedPath, plist, 'utf8');

const domain = `gui/${process.getuid?.() ?? 501}`;
spawnSync('launchctl', ['bootout', `${domain}/${label}`], { stdio: 'ignore' });
for (let attempt = 0; attempt < 50; attempt++) {
    const current = spawnSync('launchctl', ['print', `${domain}/${label}`], { stdio: 'ignore' });
    if (current.status !== 0) {
        break;
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
}
const bootstrap = spawnSync('launchctl', ['bootstrap', domain, installedPath], { encoding: 'utf8' });
if (bootstrap.status !== 0) {
    console.error(`LaunchAgent 安装失败：${bootstrap.stderr || bootstrap.stdout}`);
    process.exit(1);
}

const verify = spawnSync('launchctl', ['print', `${domain}/${label}`], { encoding: 'utf8' });
if (verify.status !== 0) {
    console.error(`LaunchAgent 安装后无法验证：${verify.stderr || verify.stdout}`);
    process.exit(1);
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
manifest.jobs ??= {};
manifest.jobs[label] = {
    description: '平安打卡网页与 API 常驻服务',
    canonicalFile: `jobs/${label}.plist`,
    stdout: `logs/${label}.out.log`,
    stderr: `logs/${label}.err.log`,
    owner: 'scripts/install-web-service.mjs',
};
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

console.log(`已安装 ${label}`);
console.log(`控制台地址：http://127.0.0.1:3001/`);
console.log(`标准文件：${path.relative(projectRoot, canonicalPath)}`);
