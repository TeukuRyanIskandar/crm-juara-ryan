import { defineConfig } from 'vitest/config'
import viteReact from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [viteReact()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.tsx', 'tests/**/*.test.ts'],
    testTimeout: 20000,
    hookTimeout: 20000,
    // All test files share one Firebase Emulator project; each file's
    // `resetEmulators()` wipes every collection, so files must not run
    // concurrently or they wipe each other's in-flight data.
    fileParallelism: false,
  },
})
