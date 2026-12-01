import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { parseArgs, type ParseArgsConfig } from 'node:util'
import { SocialMCP } from 'socialmcp'
import { readConfig } from './config.js'
import { CliError, EXIT, usage } from './errors.js'
import { VERSION } from './version.js'

export const KEYS_URL = 'https://getsocialmcp.com/app/settings?section=developers'
export const DEFAULT_BASE_URL = 'https://getsocialmcp.com/api/v1'

type Options = NonNullable<ParseArgsConfig['options']>

/** Flags every command takes. */
export const GLOBAL_OPTIONS = {
  json: { type: 'boolean' },
  'api-key': { type: 'string' },
  'base-url': { type: 'string' },
  'no-color': { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
} as const satisfies Options

export interface Global {
  json: boolean
  apiKey?: string
  baseUrl?: string
}

export interface Parsed {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  values: Record<string, any>
  positionals: string[]
  tokens: { kind: string; name?: string; value?: string }[]
}

/** Parse a command's arguments (its own flags plus the global ones). Unknown flags are a usage error. */
export function parse(args: string[], options: Options, command: string): Parsed {
  const all: Options = { ...GLOBAL_OPTIONS, ...options }
  try {
    const r = parseArgs({ args: joinDashValues(args, all), options: all, allowPositionals: true, strict: true, tokens: true })
    return r as unknown as Parsed
  } catch (e) {
    const msg = ((e as Error).message || String(e)).replace(/^TypeError \[\w+\]: /, '').split('\n')[0]
    throw usage(msg, `Run \`socialmcp ${command} --help\` to see what it takes.`)
  }
}

/**
 * parseArgs refuses a value that starts with "-" after a space (`--from -7d`, `--part "-50% off"`). A dash
 * followed by a digit is never a flag, so such values are joined to their flag (`--from=-7d`).
 */
function joinDashValues(args: string[], options: Options): string[] {
  const takesValue = new Set(
    Object.entries(options)
      .filter(([, o]) => o.type === 'string')
      .flatMap(([name, o]) => [`--${name}`, ...(o.short ? [`-${o.short}`] : [])]),
  )
  const out: string[] = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--') {
      out.push(...args.slice(i))
      break
    }
    if (takesValue.has(a) && /^-\d/.test(args[i + 1] ?? '')) out.push(a.startsWith('--') ? `${a}=${args[++i]}` : `${a}${args[++i]}`)
    else out.push(a)
  }
  return out
}

/** Which key and API to use. A flag beats the environment, which beats the saved login. */
export async function resolveAuth(g: Global): Promise<{ apiKey?: string; baseUrl: string; source: string }> {
  const config = await readConfig()
  const env = process.env
  const apiKey = g.apiKey || env.SOCIALMCP_API_KEY || config.apiKey
  const source = g.apiKey ? '--api-key' : env.SOCIALMCP_API_KEY ? 'SOCIALMCP_API_KEY' : config.apiKey ? 'config' : 'none'
  const baseUrl = (g.baseUrl || env.SOCIALMCP_BASE_URL || config.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '')
  return { apiKey, baseUrl, source }
}

export const clientHeaders = {
  'X-SocialMCP-Client': `cli/${VERSION}`,
  'User-Agent': `socialmcp-cli/${VERSION}`,
}

export function makeClient(apiKey: string, baseUrl: string): SocialMCP {
  return new SocialMCP({ apiKey, baseUrl, defaultHeaders: clientHeaders })
}

/** A client, or a clear "not logged in" error (exit 3). */
export async function client(g: Global): Promise<SocialMCP> {
  const { apiKey, baseUrl } = await resolveAuth(g)
  if (!apiKey)
    throw new CliError(
      'Not logged in.',
      EXIT.AUTH,
      'not_logged_in',
      `Run \`socialmcp login\`, or set SOCIALMCP_API_KEY. Create a key at ${KEYS_URL}`,
    )
  return makeClient(apiKey, baseUrl)
}

export async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) throw usage('Nothing piped in on stdin.', 'Pipe text in, e.g. `cat notes.md | socialmcp post -`.')
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

/** Ask for a secret on the terminal without echoing it. */
export function promptHidden(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: true })
    const r = rl as unknown as { _writeToOutput: (s: string) => void }
    let asked = false
    r._writeToOutput = (s: string) => {
      if (!asked) {
        asked = true
        process.stderr.write(s)
      }
    }
    rl.question(question, (answer) => {
      rl.close()
      process.stderr.write('\n')
      resolve(answer.trim())
    })
    rl.on('SIGINT', () => {
      rl.close()
      process.stderr.write('\n')
      reject(new CliError('Canceled.', EXIT.ERROR, 'canceled'))
    })
  })
}

/** Ask yes/no on the terminal. Without a terminal, `--yes` is required (so nothing destructive happens by accident). */
export async function confirm(question: string, yes: boolean | undefined): Promise<void> {
  if (yes) return
  if (!process.stdin.isTTY || !process.stderr.isTTY) throw usage(`${question} Add --yes to confirm when not running in a terminal.`)
  const rl = createInterface({ input: process.stdin, output: process.stderr })
  const answer = await new Promise<string>((r) => rl.question(`${question} [y/N] `, r))
  rl.close()
  if (!/^y(es)?$/i.test(answer.trim())) throw new CliError('Canceled.', EXIT.ERROR, 'canceled')
}

/** Open a link in the browser ($BROWSER, else the system's). Resolves false when it couldn't. */
export function openBrowser(url: string): Promise<boolean> {
  const custom = process.env.BROWSER
  const [cmd, args] = custom
    ? [custom.split(' ')[0], [...custom.split(' ').slice(1).filter(Boolean), url]]
    : process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
        : ['xdg-open', [url]]
  return new Promise((resolve) => {
    try {
      const child = spawn(cmd, args, { stdio: 'ignore', detached: !custom })
      child.on('error', () => resolve(false))
      child.on('spawn', () => {
        if (!custom) {
          child.unref()
          return resolve(true)
        }
      })
      child.on('exit', (code) => resolve(code === 0))
    } catch {
      resolve(false)
    }
  })
}
