import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(testDir, '..', '..');
const runnerPath = path.join(projectRoot, 'out', 'scripts', 'schedule-runner.js');

async function runRunner(cwd: string) {
    return await new Promise<{ stdout: string; stderr: string; code: number }>((resolve, reject) => {
        const child = spawn(process.execPath, [runnerPath], {
            cwd,
            env: { ...process.env, openid: '' },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (chunk: Buffer) => {
            stdout += chunk.toString();
        });
        child.stderr.on('data', (chunk: Buffer) => {
            stderr += chunk.toString();
        });
        child.once('error', reject);
        child.once('close', (code) => resolve({ stdout, stderr, code: code ?? 1 }));
    });
}

test('runner skips a disabled schedule, writes one log, and releases its lock', async () => {
    const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'csuft-schedule-runner-'));
    try {
        const result = await runRunner(temporaryRoot);
        assert.equal(result.code, 0, result.stderr);
        const toolFiles = await readdir(path.join(temporaryRoot, '.codex-tools'));
        assert.equal(toolFiles.includes('schedule-runner.lock'), false);

        const logEntries = await readdir(path.join(temporaryRoot, '总日志'), { recursive: true });
        assert.ok(logEntries.some((entry) => entry.endsWith('跳过.log')));
    }
    finally {
        await rm(temporaryRoot, { recursive: true, force: true });
    }
});

test('runner refuses to overlap an active process', async () => {
    const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'csuft-schedule-lock-'));
    try {
        await mkdir(path.join(temporaryRoot, '.codex-tools'), { recursive: true });
        await writeFile(path.join(temporaryRoot, '.codex-tools', 'schedule-runner.lock'), 'active:test', 'utf8');

        const result = await runRunner(temporaryRoot);
        assert.equal(result.code, 0, result.stderr);
        assert.match(result.stderr, /已有自动打卡任务正在运行/);
    }
    finally {
        await rm(temporaryRoot, { recursive: true, force: true });
    }
});
