import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const rootDir = resolve(__dirname, '..')

const contract = spawnSync(
  process.execPath,
  [join(__dirname, 'capture-guide-ui-contract.test.mjs')],
  { cwd: rootDir, stdio: 'inherit' },
)
if (contract.status !== 0) {
  process.exit(contract.status ?? 1)
}

const cacheBase = join(rootDir, 'node_modules', '.cache')
mkdirSync(cacheBase, { recursive: true })
const tempDir = mkdtempSync(join(cacheBase, 'desktop-tests-'))
try {
  const entries = [
    join(__dirname, 'weekly-history.test.ts'),
    join(__dirname, 'windows-proxy-and-core.test.ts'),
  ]
  const outFiles = []
  for (let i = 0; i < entries.length; i++) {
    const outFile = join(tempDir, `suite-${i}.mjs`)
    await build({
      entryPoints: [entries[i]],
      outfile: outFile,
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node22',
      external: ['electron', 'electron-store', 'node-cron', 'ws', 'axios'],
    })
    outFiles.push(outFile)
  }

  const testRun = spawnSync(process.execPath, ['--test', ...outFiles], {
    cwd: rootDir,
    stdio: 'inherit',
  })
  if (testRun.status !== 0) {
    process.exit(testRun.status ?? 1)
  }
} finally {
  rmSync(tempDir, { recursive: true, force: true })
}
