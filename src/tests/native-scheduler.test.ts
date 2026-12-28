import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
    buildLaunchAgentPlist,
    buildWindowsInstallScript,
    buildWindowsStatusScript,
    computeSystemLocalTriggerTime,
    getNativeSchedulerDriver,
    getPreferredNodePath,
    quoteWindowsArgument,
    resolveScheduleInvocation,
} from '../native-scheduler.js';

test('native scheduler selection covers macOS and Windows', () => {
    assert.equal(getNativeSchedulerDriver('darwin'), 'launchd');
    assert.equal(getNativeSchedulerDriver('win32'), 'schtasks');
    assert.equal(getNativeSchedulerDriver('linux'), null);
});

test('project runtime Node is preferred for scheduled jobs', async () => {
    const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'csuft-node-runtime-'));
    try {
        const runtimeNode = path.join(temporaryRoot, '.runtime', 'node', 'bin', process.platform === 'win32' ? 'node.exe' : 'node');
        await mkdir(path.dirname(runtimeNode), { recursive: true });
        await writeFile(runtimeNode, '', 'utf8');
        const tsxCli = path.join(temporaryRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');
        const runner = path.join(temporaryRoot, 'src', 'scripts', 'schedule-runner.ts');
        await mkdir(path.dirname(tsxCli), { recursive: true });
        await mkdir(path.dirname(runner), { recursive: true });
        await writeFile(tsxCli, '', 'utf8');
        await writeFile(runner, '', 'utf8');

        assert.equal(getPreferredNodePath(temporaryRoot), runtimeNode);
    }
    finally {
        await rm(temporaryRoot, { recursive: true, force: true });
    }
});

test('LaunchAgent plist quotes paths and schedules the configured minute', () => {
    const plist = buildLaunchAgentPlist({
        label: 'com.example.test',
        invocation: {
            command: '/Applications/Node & Tools/node',
            args: ['/Users/example/My Project/node_modules/tsx/dist/cli.mjs', '/Users/example/My Project/src/scripts/schedule-runner.ts'],
        },
        workingDirectory: '/Users/example/My Project',
        hour: 21,
        minute: 5,
        stdoutPath: '/Users/example/My Project/automation/launchd/logs/com.example.test.out.log',
        stderrPath: '/Users/example/My Project/automation/launchd/logs/com.example.test.err.log',
        nodePath: '/Applications/Node & Tools/node',
    });

    assert.match(plist, /<key>Hour<\/key>\s*<integer>21<\/integer>/);
    assert.match(plist, /<key>Minute<\/key>\s*<integer>5<\/integer>/);
    assert.match(plist, /Node &amp; Tools/);
    assert.match(plist, /<key>TZ<\/key>\s*<string>Asia\/Shanghai<\/string>/);
    assert.match(plist, /<key>TMPDIR<\/key>\s*<string>[\\/]Users[\\/]example[\\/]My Project[\\/]\.runtime[\\/]tmp<\/string>/);
    assert.match(plist, /<key>npm_config_cache<\/key>\s*<string>[\\/]Users[\\/]example[\\/]My Project[\\/]\.runtime[\\/]npm-cache<\/string>/);
    assert.match(plist, /<key>StandardOutPath<\/key>\s*<string>\/dev\/null<\/string>/);
    assert.match(plist, /<key>StandardErrorPath<\/key>\s*<string>\/dev\/null<\/string>/);
    assert.match(plist, /<key>CSUFT_LAUNCHD_LABEL<\/key>\s*<string>com.example.test<\/string>/);
});

test('Windows task script enables catch-up, retries, and current-user execution', () => {
    const script = buildWindowsInstallScript();
    assert.match(script, /StartWhenAvailable/);
    assert.match(script, /AllowStartIfOnBatteries/);
    assert.match(script, /DontStopIfGoingOnBatteries/);
    assert.match(script, /RestartCount 3/);
    assert.match(script, /LogonType Interactive/);
    assert.match(script, /Register-ScheduledTask/);
    assert.match(script, /-Force/);
});

test('Windows status script filters unset Task Scheduler timestamps', () => {
    const script = buildWindowsStatusScript();
    assert.match(script, /\[datetime\]::MinValue/);
    assert.match(script, /lastRunTime/);
    assert.match(script, /nextRunTime/);
});

test('Windows task arguments keep paths with spaces as one argument', () => {
    assert.equal(quoteWindowsArgument('C:\\Program Files\\nodejs\\node.exe'), '"C:\\Program Files\\nodejs\\node.exe"');
    assert.equal(quoteWindowsArgument('C:\\项目\\node.exe'), 'C:\\项目\\node.exe');
    assert.equal(quoteWindowsArgument('C:\\folder with space\\runner.js'), '"C:\\folder with space\\runner.js"');
});

test('runner invocation supports both project TypeScript and compiled output', async () => {
    const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'csuft-runner-'));
    try {
        const tsxCli = path.join(temporaryRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');
        const sourceRunner = path.join(temporaryRoot, 'src', 'scripts', 'schedule-runner.ts');
        await mkdir(path.dirname(tsxCli), { recursive: true });
        await mkdir(path.dirname(sourceRunner), { recursive: true });
        await writeFile(tsxCli, '', 'utf8');
        await writeFile(sourceRunner, '', 'utf8');

        const sourceInvocation = resolveScheduleInvocation(temporaryRoot, '/usr/bin/node');
        assert.deepEqual(sourceInvocation.args, [tsxCli, sourceRunner]);

        const launchdRunner = path.join(temporaryRoot, 'src', 'scripts', 'launchd-entry.ts');
        await writeFile(launchdRunner, '', 'utf8');
        const launchdInvocation = resolveScheduleInvocation(temporaryRoot, '/usr/bin/node', 'launchd-entry');
        assert.deepEqual(launchdInvocation.args, [tsxCli, launchdRunner]);

        await rm(tsxCli);
        const compiledRunner = path.join(temporaryRoot, 'out', 'scripts', 'schedule-runner.js');
        await mkdir(path.dirname(compiledRunner), { recursive: true });
        await writeFile(compiledRunner, '', 'utf8');
        const compiledInvocation = resolveScheduleInvocation(temporaryRoot, '/usr/bin/node');
        assert.deepEqual(compiledInvocation.args, [compiledRunner]);
    }
    finally {
        await rm(temporaryRoot, { recursive: true, force: true });
    }
});

test('system-local trigger time is derived from Shanghai time', () => {
    const trigger = computeSystemLocalTriggerTime('21:05', new Date('2026-10-29T00:00:00.000Z'));
    assert.ok(trigger.hour >= 0 && trigger.hour <= 23);
    assert.ok(trigger.minute >= 0 && trigger.minute <= 59);
});
