import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(testDir, '..', '..');

test('schedule config is created in an empty project and is validated', async () => {
    const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'csuft-schedule-config-'));
    const originalCwd = process.cwd();
    process.chdir(temporaryRoot);

    try {
        const moduleUrl = `${pathToFileURL(path.join(projectRoot, 'out', 'scheduler.js')).href}?test=${Date.now()}`;
        const scheduler = await import(moduleUrl) as typeof import('../scheduler.js');

        const initial = await scheduler.loadScheduleConfig();
        assert.equal(initial.enabled, false);

        const saved = await scheduler.saveScheduleConfig({
            enabled: true,
            mode: 'daily',
            time: '21:05',
            dates: [],
        });
        assert.equal(saved.enabled, true);
        assert.ok(saved.nextRunAt);

        const scheduleText = await readFile(path.join(temporaryRoot, '.codex-tools', 'schedule.json'), 'utf8');
        assert.equal(JSON.parse(scheduleText).time, '21:05');
        const files = await readdir(path.join(temporaryRoot, '.codex-tools'));
        assert.deepEqual(files, ['schedule.json']);

        await assert.rejects(
            scheduler.saveScheduleConfig({ enabled: true, time: '25:99' }),
            /HH:mm 格式/,
        );
        await assert.rejects(
            scheduler.saveScheduleConfig({ enabled: true, mode: 'dates', dates: ['2026-02-31'] }),
            /有效日期/,
        );
        assert.equal(JSON.parse(await readFile(path.join(temporaryRoot, '.codex-tools', 'schedule.json'), 'utf8')).time, '21:05');
    }
    finally {
        process.chdir(originalCwd);
        await rm(temporaryRoot, { recursive: true, force: true });
    }
});

test('next run time follows the configured Shanghai rules', async () => {
    const moduleUrl = `${pathToFileURL(path.join(projectRoot, 'out', 'scheduler.js')).href}?next=${Date.now()}`;
    const scheduler = await import(moduleUrl) as typeof import('../scheduler.js');
    const config = scheduler.sanitizeScheduleConfig({
        enabled: true,
        mode: 'weekdays',
        time: '21:05',
        dates: [],
    });

    const nextRun = scheduler.computeNextRunAt(config, new Date('2026-10-30T13:06:00.000Z'));
    assert.equal(nextRun, '2026-11-02T13:05:00.000Z');
});
