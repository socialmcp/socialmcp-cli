import type { Account, Link, SocialMCP } from '@socialmcp/sdk'
import { type Global, client, openBrowser, parse } from '../context.js'
import { usage } from '../errors.js'
import { accountLabel, c, err, json, networkName, out, relative, status, success, table, when } from '../output.js'
import { formatSlot, parseSlot } from '../slots.js'
import { list, networks } from './posts.js'

const g = (values: Record<string, any>): Global => ({ json: !!values.json, apiKey: values['api-key'], baseUrl: values['base-url'] })

const slotsText = (a: Account) => (a.postingTimes === null ? c.dim('not set') : a.postingTimes.length ? a.postingTimes.map(formatSlot).join('; ') : c.dim('none'))

export async function listAccounts(args: string[]): Promise<void> {
  const { values } = parse(args, {}, 'accounts list')
  const accounts = await (await client(g(values))).accounts.list()
  if (values.json) return json(accounts)
  if (!accounts.length) return out(c.dim('No accounts connected yet. Run `socialmcp accounts connect x`.'))
  table(
    ['id', 'network', 'account', 'status', 'posting slots'],
    accounts.map((a) => [a.id, networkName(a.network), a.username ? `@${a.username}` : (a.displayName ?? '-'), status(a.status), slotsText(a)]),
  )
}

export async function listNetworks(args: string[]): Promise<void> {
  const { values } = parse(args, {}, 'networks')
  const nets = await (await client(g(values))).networks.list()
  if (values.json) return json(nets)
  table(
    ['id', 'name', 'characters', 'threads', 'images', 'articles'],
    nets.map((n) => [n.id, n.name, String(n.characterLimit), n.threads ? 'yes' : 'no', String(n.maxImages), n.articles ? 'yes' : 'no']),
  )
}

/** Account ids from --account and --network (all connected accounts when neither is given). */
async function pickAccounts(social: SocialMCP, values: Record<string, any>, all: boolean): Promise<{ ids: string[] | undefined; accounts: Account[] }> {
  const ids = list(values.account, 'account')
  const nets = networks(values.network)
  if (!nets.length && (ids.length || !all)) return { ids: ids.length ? ids : undefined, accounts: [] }
  const accounts = await social.accounts.list()
  const picked = accounts.filter((a) => (nets.length ? nets.includes(a.network) : true)).map((a) => a.id)
  if (nets.length && !picked.length) throw usage(`No connected account on ${nets.map(networkName).join(' or ')}.`)
  return { ids: [...new Set([...ids, ...picked])], accounts }
}

const ACCOUNT_FLAGS = {
  account: { type: 'string', short: 'a', multiple: true },
  network: { type: 'string', short: 'n', multiple: true },
} as const

export async function listSlots(args: string[]): Promise<void> {
  const { values } = parse(args, ACCOUNT_FLAGS, 'slots list')
  const ids = list(values.account, 'account')
  const nets = networks(values.network)
  let accounts = await (await client(g(values))).accounts.list()
  accounts = accounts.filter((a) => (!ids.length || ids.includes(a.id)) && (!nets.length || nets.includes(a.network)))
  if (values.json) return json(accounts.map((a) => ({ accountId: a.id, network: a.network, username: a.username, postingTimes: a.postingTimes })))
  if (!accounts.length) return out(c.dim('No matching accounts.'))
  table(['account', 'id', 'posting slots'], accounts.map((a) => [accountLabel(a.network, a.username), a.id, slotsText(a)]))
}

export async function setSlots(args: string[]): Promise<void> {
  const { values, positionals } = parse(args, { ...ACCOUNT_FLAGS, none: { type: 'boolean' } }, 'slots set')
  if (!positionals.length && !values.none)
    throw usage('Give the posting slots, e.g. socialmcp slots set "09:00 mon-fri" "17:30 sat,sun"', 'Use --none to turn posting slots off.')
  if (positionals.length && values.none) throw usage('Give posting slots or --none, not both.')
  const times = positionals.map(parseSlot)
  const social = await client(g(values))
  const { ids } = await pickAccounts(social, values, false)
  const r = await social.postingTimes.set({ times, ...(ids ? { accounts: ids } : {}) })
  if (values.json) return json(r)
  success(times.length ? `Posting slots set: ${times.map(formatSlot).join('; ')}` : 'Posting slots turned off')
  for (const a of r.accounts) out(c.dim(`  ${accountLabel(a.network, a.username)}`))
  if (r.moved) out(`${r.moved} upcoming post${r.moved === 1 ? '' : 's'} moved to the new slots.`)
  if (r.kept) out(`${r.kept} post${r.kept === 1 ? '' : 's'} kept their time (no slot left for them).`)
}

export async function nextSlot(args: string[]): Promise<void> {
  const { values } = parse(args, { ...ACCOUNT_FLAGS, units: { type: 'string' } }, 'slots next')
  const social = await client(g(values))
  const { ids, accounts } = await pickAccounts(social, values, true)
  if (!ids?.length) throw usage('No connected accounts.', 'Run `socialmcp accounts connect x` first.')
  const units = values.units === undefined ? undefined : Number(values.units)
  if (units !== undefined && (!Number.isInteger(units) || units < 1)) throw usage('--units is a whole number, 1 or more.')
  const next = await social.postingTimes.next({ accounts: ids, ...(units ? { units } : {}) })
  if (values.json) return json(next)
  if (!next.length) return out(c.dim('No open posting slot. Set some with `socialmcp slots set "09:00 mon-fri"`.'))
  const label = (aid: string) => {
    const a = accounts.find((x) => x.id === aid)
    return a ? accountLabel(a.network, a.username) : aid
  }
  for (const n of next) out(`${c.bold(when(n.at))} ${c.dim(`(${relative(n.at)})`)}  ${n.accountIds.map(label).join(', ')}`)
}

export async function openSlots(args: string[]): Promise<void> {
  const { values } = parse(args, { days: { type: 'string' } }, 'slots open')
  const days = values.days === undefined ? 7 : Number(values.days)
  if (!Number.isInteger(days) || days < 1 || days > 60) throw usage('--days is a number from 1 to 60.')
  const from = new Date()
  const to = new Date(from.getTime() + days * 864e5)
  const open = await (await client(g(values))).postingTimes.open({ from, to })
  if (values.json) return json(open)
  if (!open.length) return out(c.dim(`No open posting slots in the next ${days} days.`))
  table(['when', 'accounts'], open.map((o) => [when(o.at), o.accountIds.join(', ')]))
}

async function showLink(link: Link, values: Record<string, any>, what: string): Promise<void> {
  if (values.json) return json(link)
  if (values.print) return out(link.url)
  if (await openBrowser(link.url)) {
    success(`Opened ${what} in your browser.`)
    return
  }
  err(c.dim(`Couldn't open a browser. Open this link (single use, valid ${relative(link.expiresAt).replace(/^in /, 'for ')}):`, true))
  out(link.url)
}

/** socialmcp open [post-id | settings | /app/...]: the dashboard, already signed in. */
export async function open(args: string[]): Promise<void> {
  const { values, positionals } = parse(args, { print: { type: 'boolean' } }, 'open')
  if (positionals.length > 1) throw usage('Give at most one thing to open: a post id, "settings" or a dashboard path.')
  const target = positionals[0]
  const path = !target
    ? '/app'
    : target === 'settings'
      ? '/app/settings'
      : target === 'developers' || target === 'keys'
        ? '/app/settings?section=developers'
        : target.startsWith('/app')
          ? target
          : `/app?post=${encodeURIComponent(target)}`
  const link = await (await client(g(values))).loginLinks.create({ path })
  await showLink(link, values, path.startsWith('/app?post=') ? `post ${target}` : 'the dashboard')
}

export async function connect(args: string[]): Promise<void> {
  const { values, positionals } = parse(args, { print: { type: 'boolean' } }, 'accounts connect')
  if (positionals.length !== 1) throw usage('Name one network: socialmcp accounts connect x')
  if (!positionals[0].trim()) throw usage('Name one network: socialmcp accounts connect x')
  const [network] = networks(positionals)
  const link = await (await client(g(values))).accounts.connect(network)
  await showLink(link, values, `the page to connect ${networkName(network)}`)
}
