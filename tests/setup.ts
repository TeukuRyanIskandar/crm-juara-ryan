import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'

// Explicit because we import test hooks per-file instead of using vitest's
// `globals: true` — RTL's own auto-cleanup only registers when it can see
// `afterEach` as a global, which it isn't here.
afterEach(() => {
  cleanup()
})
