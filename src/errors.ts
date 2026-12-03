import { APIConnectionError, APIError, SocialMCPError } from '@socialmcp/sdk'
import { c, err } from './output.js'

/** Exit codes. Stable: scripts and agents may branch on them. Documented in the README. */
export const EXIT = {
  OK: 0,
  /** Something unexpected. */
  ERROR: 1,
  /** Bad command, flag or value: nothing was sent. */
  USAGE: 2,
  /** No API key, or the key was refused (401/403). */
  AUTH: 3,
  /** Not found (404). */
  NOT_FOUND: 4,
  /** The API refused the request: too long, bad media, wrong state… (400, 409, 410, 413, 415, 422). */
  INVALID: 5,
  /** A posting limit: the daily limit, or another post on that account too close in time (429). */
  LIMIT: 6,
  /** Couldn't reach SocialMCP, timed out, or a server error (5xx) after retries. */
  UNAVAILABLE: 7,
  /** With --wait: the post failed (or only partly went out) on a network. */
  POST_FAILED: 8,
} as const

/** An error the CLI raises itself, with its exit code. */
export class CliError extends Error {
  constructor(
    message: string,
    readonly exitCode: number = EXIT.ERROR,
    readonly code = 'cli_error',
    readonly hint?: string,
  ) {
    super(message)
  }
}

export const usage = (message: string, hint?: string): CliError => new CliError(message, EXIT.USAGE, 'usage', hint)

export function exitCodeFor(e: unknown): number {
  if (e instanceof CliError) return e.exitCode
  if (e instanceof APIError) {
    if (e.status === 401 || e.status === 403) return EXIT.AUTH
    if (e.status === 404) return EXIT.NOT_FOUND
    if (e.status === 429) return EXIT.LIMIT
    if (e.status >= 500 || e.status === 408) return EXIT.UNAVAILABLE
    return EXIT.INVALID
  }
  if (e instanceof APIConnectionError) return EXIT.UNAVAILABLE
  return EXIT.ERROR
}

/** Print an error to stderr: one readable line (or JSON with --json), and return its exit code. */
export function report(e: unknown, asJson: boolean): number {
  const code = exitCodeFor(e)
  if (asJson) {
    const body: Record<string, unknown> =
      e instanceof APIError
        ? { code: e.code, message: e.message, status: e.status, ...(e.details ? { details: e.details } : {}) }
        : e instanceof CliError
          ? { code: e.code, message: e.message }
          : e instanceof APIConnectionError
            ? { code: 'connection_error', message: e.message }
            : { code: 'error', message: (e as Error)?.message ?? String(e) }
    process.stderr.write(JSON.stringify({ error: { ...body, exitCode: code } }) + '\n')
    return code
  }
  const message = (e as Error)?.message ?? String(e)
  const tag = e instanceof APIError && e.code !== 'unknown' ? c.dim(` (${e.code})`, true) : ''
  err(`${c.red('error', true)} ${message}${tag}`)
  if (e instanceof APIError && e.details) {
    for (const [k, v] of Object.entries(e.details)) err(c.dim(`  ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`, true))
  }
  const hint =
    e instanceof CliError
      ? e.hint
      : e instanceof APIError && e.status === 401
        ? 'Run `socialmcp login` with a valid key, or set SOCIALMCP_API_KEY.'
        : undefined
  if (hint) err(c.dim(hint, true))
  if (!(e instanceof SocialMCPError) && !(e instanceof CliError) && process.env.SOCIALMCP_DEBUG) err(String((e as Error)?.stack))
  return code
}
