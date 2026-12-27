import { existsSync } from 'node:fs'
import { defineConfig } from '@playwright/test'

const edgeCandidates = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
]
const executablePath = edgeCandidates.find((candidate) => existsSync(candidate))

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global.setup.ts',
  timeout: 60_000,
  use: {
    baseURL: 'http://127.0.0.1:4173',
    browserName: 'chromium',
    viewport: { width: 393, height: 873 },
    launchOptions: executablePath ? { executablePath } : undefined,
  },
})
