import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Times in the date-parser tests are read in this zone; the CLI subprocesses get it too.
    env: { TZ: 'Europe/Berlin' },
    testTimeout: 20_000,
  },
})
