import { readdirSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const testRoot = path.resolve('out', 'tests');
const testFiles = readdirSync(testRoot, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.test.js'))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort();

if (testFiles.length === 0) {
    console.error('No compiled test files were found.');
    process.exit(1);
}

const result = spawnSync(process.execPath, ['--test', ...testFiles], {
    stdio: 'inherit',
});

process.exit(result.status ?? 1);
