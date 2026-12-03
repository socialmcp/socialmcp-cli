import { AuthenticationError } from '@socialmcp/sdk'
import { clearConfig, configPath, readConfig, writeConfig } from '../config.js'
import { DEFAULT_BASE_URL, KEYS_URL, client, makeClient, parse, promptHidden, readStdin, resolveAuth } from '../context.js'
import { CliError, EXIT, usage } from '../errors.js'
import { accountLabel, c, err, json, out, status, success } from '../output.js'

/** socialmcp login: check a key with GET /me and save it (0600). */
export async function login(args: string[]): Promise<void> {
  const { values, positionals } = parse(args, { 'with-token': { type: 'boolean' } }, 'login')
  if (positionals.length) throw usage('login takes no arguments.', 'Pass the key with --api-key, pipe it in, or paste it when asked.')
  const env = process.env

  let key: string | undefined = values['api-key']
  if (!key && (values['with-token'] || !process.stdin.isTTY)) {
    key = (await readStdin()).trim()
    if (!key) throw usage('No API key on stdin.', `Pipe it in (echo "$KEY" | socialmcp login) or pass --api-key. Create a key at ${KEYS_URL}`)
  }
  if (!key) {
    err(`Create an API key at ${c.cyan(KEYS_URL, true)}`)
    key = await promptHidden('Paste your API key: ')
  }
  if (!key) throw usage('No API key given.')

  const saved = await readConfig()
  const baseUrl = (values['base-url'] || env.SOCIALMCP_BASE_URL || saved.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '')
  let me
  try {
    me = await makeClient(key, baseUrl).me()
  } catch (e) {
    if (e instanceof AuthenticationError)
      throw new CliError('That API key was refused. Nothing was saved.', EXIT.AUTH, e.code, `Check it, or create a new one at ${KEYS_URL}`)
    throw e
  }
  const file = await writeConfig({ apiKey: key, ...(values['base-url'] ? { baseUrl } : saved.baseUrl ? { baseUrl: saved.baseUrl } : {}) })

  if (values.json) return json({ user: me.user, configPath: file })
  success(`Logged in as ${c.bold(me.user.name || me.user.email)} ${c.dim(`(${me.user.email})`)}`)
  out(c.dim(`Key saved to ${file}`))
  if (env.SOCIALMCP_API_KEY && env.SOCIALMCP_API_KEY !== key)
    err(c.yellow('Note: SOCIALMCP_API_KEY is set in this shell and is used instead of the saved key.', true))
}

export async function logout(args: string[]): Promise<void> {
  const { values } = parse(args, {}, 'logout')
  const removed = await clearConfig()
  if (values.json) return json({ loggedOut: removed })
  if (removed) success(`Logged out. Removed the key from ${configPath()}`)
  else out('No saved key. Nothing to do.')
  if (process.env.SOCIALMCP_API_KEY) err(c.yellow('SOCIALMCP_API_KEY is still set in this shell, so commands keep working with it.', true))
}

export async function whoami(args: string[]): Promise<void> {
  const { values } = parse(args, {}, 'whoami')
  const g = { json: !!values.json, apiKey: values['api-key'], baseUrl: values['base-url'] }
  const me = await (await client(g)).me()
  const { source, baseUrl } = await resolveAuth(g)
  if (values.json) return json(me)
  out(`${c.bold(me.user.name || me.user.email)} ${c.dim(`(${me.user.email})`)}`)
  out(`Plan      ${me.plan?.plan?.name ?? me.user.plan}`)
  out(`Timezone  ${me.settings.timezone}`)
  out(`Key from  ${source === 'config' ? configPath() : source}`)
  if (baseUrl !== DEFAULT_BASE_URL) out(`API       ${baseUrl}`)
  if (me.user.paused) out(c.yellow('Posting is paused for this account.'))
  out()
  if (!me.accounts.length) out(c.dim('No accounts connected yet. Run `socialmcp accounts connect x`.'))
  for (const a of me.accounts) out(`${accountLabel(a.network, a.username)}  ${status(a.status)}  ${c.dim(a.id)}`)
}
