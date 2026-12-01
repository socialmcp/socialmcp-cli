import { defineConfig } from 'tsup'

// One ESM file with a shebang. `socialmcp` (the SDK) stays a dependency; it is not bundled.
export default defineConfig({
  entry: ['src/cli.ts'],
  format: ['esm'],
  clean: true,
  target: 'node18',
  platform: 'node',
})
