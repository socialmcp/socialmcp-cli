import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The built CLI, exactly what `npm i -g @socialmcp/cli` puts on the PATH. */
export const CLI = fileURLToPath(new URL('../dist/cli.js', import.meta.url))
/** Set to a standalone binary (bin/<platform>/socialmcp) to run the same tests against it. */
const BIN = process.env.SOCIALMCP_CLI_BIN

export const tempDir = (): string => mkdtempSync(join(tmpdir(), 'socialmcp-cli-test-'))

export interface Result {
  code: number
  stdout: string
  stderr: string
}

/**
 * Run the CLI as a subprocess with a clean environment (no key, its own config folder) plus `env`.
 * stdin gets `input` (or is closed empty).
 */
export function run(args: string[], opts: { env?: Record<string, string | undefined>; input?: string } = {}): Promise<Result> {
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? '',
    TZ: 'Europe/Berlin',
    SOCIALMCP_CONFIG_DIR: tempDir(),
  }
  for (const [k, v] of Object.entries(opts.env ?? {})) if (v !== undefined) env[k] = v
  return new Promise((resolve, reject) => {
    const [cmd, argv] = BIN ? [BIN, args] : [process.execPath, [CLI, ...args]]
    const child = spawn(cmd, argv, { env, stdio: ['pipe', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('error', reject)
    child.on('close', (code) => resolve({ code: code ?? -1, stdout, stderr }))
    child.stdin.end(opts.input ?? '')
  })
}
