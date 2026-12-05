import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { runScheduledSignIn } from './schedule-runner.js';

function serializeError(error: unknown) {
    return error instanceof Error ? error.stack ?? error.message : String(error);
}

function timestamp() {
    return new Date().toLocaleString('zh-CN', { hour12: false });
}

async function appendLog(filePath: string, message: string) {
    await appendFile(filePath, `[${timestamp()}] ${message}\n`, 'utf8');
}

async function main() {
    const label = process.env.CSUFT_LAUNCHD_LABEL ?? 'com.csuft.pingan-daka.schedule';
    const logDir = process.env.CSUFT_LAUNCHD_LOG_DIR ?? path.join(process.cwd(), 'automation', 'launchd', 'logs');
    const outPath = path.join(logDir, `${label}.out.log`);
    const errorPath = path.join(logDir, `${label}.err.log`);

    await mkdir(logDir, { recursive: true });
    await appendLog(outPath, `LaunchAgent 已启动，pid=${process.pid}`);

    try {
        await runScheduledSignIn();
        await appendLog(outPath, `LaunchAgent 执行结束，pid=${process.pid}`);
    }
    catch (error) {
        await appendLog(errorPath, `LaunchAgent 执行失败：${serializeError(error)}`);
        process.exitCode = 1;
    }
}

await main();
