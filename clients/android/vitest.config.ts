import { mergeConfig } from 'vite'
import { defineConfig } from 'vitest/config'
import viteConfig from './vite.config'

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'jsdom',
      include: ['src/**/*.test.{ts,tsx}'],
      setupFiles: ['./src/test/setup.ts'],
      clearMocks: true,
      restoreMocks: true,
      coverage: {
        provider: 'v8',
        include: [
          'src/core/checkinFlow.ts',
          'src/core/checkinWindow.ts',
          'src/core/privacy.ts',
          'src/storage/localStore.ts',
        ],
        reporter: ['text', 'json-summary'],
        reportsDirectory: './coverage',
        thresholds: {
          statements: 80,
          functions: 80,
          lines: 80,
        },
      },
    },
  }),
)
