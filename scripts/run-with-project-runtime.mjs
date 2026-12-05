import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import process from 'node:process';

const projectRoot = path.resolve(import.meta.dirname, '..');
const runtimeRoot = path.join(projectRoot, '.runtime');
const directories = {
    temp: path.join(runtimeRoot, 'tmp'),
    cache: path.join(runtimeRoot, 'cache'),
    npmCache: path.join(runtimeRoot, 'npm-cache'),
    pipCache: path.join(runtimeRoot, 'pip-cache'),
    pythonBytecode: path.join(runtimeRoot, 'pycache'),
    logs: path.join(runtimeRoot, 'logs'),
};

for (const directory of Object.values(directories)) {
    mkdirSync(directory, { recursive: true });
}

const scriptName = process.argv[2];
if (!scriptName) {
    console.error('Usage: node scripts/run-with-project-runtime.mjs <npm-script>');
    process.exit(1);
}

const env = {
    ...process.env,
    CSUFT_RUNTIME_ROOT: runtimeRoot,
    TMPDIR: directories.temp,
    TMP: directories.temp,
    TEMP: directories.temp,
    XDG_CACHE_HOME: directories.cache,
    npm_config_cache: directories.npmCache,
    PIP_CACHE_DIR: directories.pipCache,
    PYTHONPYCACHEPREFIX: directories.pythonBytecode,
};

const npmExecPath = process.env.npm_execpath;
const command = npmExecPath ? process.execPath : (process.platform === 'win32' ? 'npm.cmd' : 'npm');
const args = npmExecPath ? [npmExecPath, 'run', scriptName] : ['run', scriptName];

const child = spawn(command, args, {
    cwd: projectRoot,
    env,
    stdio: 'inherit',
});

child.once('error', (error) => {
    console.error('Failed to start the project runtime:', error);
    process.exit(1);
});
child.once('exit', (code, signal) => {
    if (signal) {
        process.kill(process.pid, signal);
        return;
    }
    process.exit(code ?? 1);
});
