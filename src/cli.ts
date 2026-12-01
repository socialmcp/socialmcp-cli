#!/usr/bin/env node
import { connect, listAccounts, listNetworks, listSlots, nextSlot, open, openSlots, setSlots } from './commands/account.js'
import { login, logout, whoami } from './commands/auth.js'
import { cancelPost, create, deletePost, editPost, getPost, listPosts, retryPost } from './commands/posts.js'
import { EXIT, report, usage } from './errors.js'
import { HELP } from './help.js'
import { disableColor, out } from './output.js'
import { VERSION } from './version.js'

// Node 18 warns that the File it builds for an image upload is experimental. That's Node talking to
// developers, not something a person posting from their terminal should see.
const emitWarning = process.emitWarning.bind(process)
process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
  const type = typeof rest[0] === 'string' ? rest[0] : (rest[0] as { type?: string } | undefined)?.type
  if (type === 'ExperimentalWarning' || (warning instanceof Error && warning.name === 'ExperimentalWarning')) return
  return (emitWarning as (...args: unknown[]) => void)(warning, ...rest)
}) as typeof process.emitWarning

type Handler = (args: string[]) => Promise<number | void>

const COMMANDS: Record<string, Handler> = {
  post: create,
  'posts list': listPosts,
  'posts get': getPost,
  'posts edit': editPost,
  'posts cancel': cancelPost,
  'posts retry': retryPost,
  'posts delete': deletePost,
  'accounts list': listAccounts,
  'accounts connect': connect,
  networks: listNetworks,
  'slots list': listSlots,
  'slots set': setSlots,
  'slots next': nextSlot,
  'slots open': openSlots,
  login,
  logout,
  whoami,
  open,
}

const GROUPS = new Set(['posts', 'accounts', 'slots'])
const ALIASES: Record<string, string> = {
  account: 'accounts',
  slot: 'slots',
  'networks list': 'networks',
  'posts ls': 'posts list',
  'posts create': 'post',
  'posts view': 'posts get',
  'posts update': 'posts edit',
  'posts rm': 'posts delete',
  'accounts ls': 'accounts list',
  'slots ls': 'slots list',
}
/** Global flags that take a value: skipped when looking for the command name. */
const VALUE_FLAGS = new Set(['--api-key', '--base-url'])

/** Split argv into the command ("posts list") and the rest. */
function route(argv: string[]): { name: string; rest: string[] } {
  const rest: string[] = []
  const words: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const want = words.length === 0 || (words.length === 1 && GROUPS.has(ALIASES[words[0]] ?? words[0]))
    if (a === '--') {
      rest.push(...argv.slice(i))
      break
    }
    if (a.startsWith('-') && a !== '-') {
      rest.push(a)
      if (VALUE_FLAGS.has(a) && i + 1 < argv.length) rest.push(argv[++i])
      continue
    }
    if (want) {
      words.push(words.length === 0 ? (ALIASES[a] ?? a) : a)
      continue
    }
    rest.push(a)
  }
  let name = words.join(' ')
  name = ALIASES[name] ?? name
  return { name, rest }
}

export async function main(argv: string[]): Promise<number> {
  const flagsEnd = argv.indexOf('--') === -1 ? argv.length : argv.indexOf('--')
  const flags = argv.slice(0, flagsEnd)
  const asJson = flags.includes('--json')
  if (flags.includes('--no-color')) disableColor()
  try {
    if (argv[0] === '--version' || argv[0] === '-v' || argv[0] === 'version') {
      out(asJson ? JSON.stringify({ version: VERSION }) : `socialmcp ${VERSION}`)
      return EXIT.OK
    }
    if (argv[0] === 'help') {
      const { name } = route(argv.slice(1))
      if (name && !HELP[name]) throw usage(`No help for "${name}".`, 'Run `socialmcp --help` for the commands.')
      out(HELP[name])
      return EXIT.OK
    }
    const { name, rest } = route(argv)
    const wantsHelp = flags.includes('--help') || flags.includes('-h')
    if (!name) {
      out(HELP[''])
      return wantsHelp || !argv.length ? EXIT.OK : EXIT.USAGE
    }
    if (wantsHelp) {
      if (!HELP[name]) throw usage(`Unknown command "${name}".`, 'Run `socialmcp --help` for the commands.')
      out(HELP[name])
      return EXIT.OK
    }
    const handler = COMMANDS[name]
    if (!handler) {
      if (GROUPS.has(name)) {
        out(HELP[name])
        return EXIT.USAGE
      }
      const [group] = name.split(' ')
      throw usage(
        `Unknown command "${name}".`,
        GROUPS.has(group) ? `Run \`socialmcp ${group} --help\` for its commands.` : 'Run `socialmcp --help` for the commands.',
      )
    }
    return (await handler(rest)) ?? EXIT.OK
  } catch (e) {
    return report(e, asJson)
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code
  },
  (e) => {
    process.exitCode = report(e, false)
  },
)
