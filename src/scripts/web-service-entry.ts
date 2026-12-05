import { appendFileSync, closeSync, openSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { spawn } from 'node:child_process';

const projectRoot = process.cwd();
const label = process.env.CSUFT_LAUNCHD_LABEL ?? 'com.csuft.pingan-daka.web';
const logDir = process.env.CSUFT_LAUNCHD_LOG_DIR ?? path.join(projectRoot, 'automation', 'launchd', 'logs');
const outPath = path.join(logDir, `${label}.out.log`);
const errPath = path.join(logDir, `${label}.err.log`);
const serverPath = path.join(projectRoot, 'out', 'server.js');

function timestamp() {
    return new Date().toLocaleString('zh-CN', { hour12: false });
}

async function main() {
    await mkdir(logDir, { recursive: true });
    appendFileSync(outPath, `[${timestamp()}] 网页服务正在启动，pid=${process.pid}\n`, 'utf8');

    const outFd = openSync(outPath, 'a');
    const errFd = openSync(errPath, 'a');
    const child = spawn(process.execPath, [serverPath], {
        cwd: projectRoot,
        env: {
            ...process.env,
            NODE_ENV: 'production',
        },
        stdio: ['ignore', outFd, errFd],
    });

    closeSync(outFd);
    closeSync(errFd);

    const forwardSignal = (signal: NodeJS.Signals) => {
        if (!child.killed) {
            child.kill(signal);
        }
    };
    process.on('SIGTERM', () => forwardSignal('SIGTERM'));
    process.on('SIGINT', () => forwardSignal('SIGINT'));

    child.once('error', (error) => {
        appendFileSync(errPath, `[${timestamp()}] 网页服务启动失败：${error.stack ?? error.message}\n`, 'utf8');
        process.exit(1);
    });
    child.once('exit', (code, signal) => {
        appendFileSync(outPath, `[${timestamp()}] 网页服务已退出，code=${code ?? 'null'} signal=${signal ?? 'null'}\n`, 'utf8');
        process.exit(code ?? 1);
    });
}

await main();
