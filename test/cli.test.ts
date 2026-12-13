import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { VERSION } from '../src/version.js'
import { fakeApi, post, send } from './fake-server.js'
import { run, tempDir } from './run.js'

let api: Awaited<ReturnType<typeof fakeApi>>
let env: Record<string, string>

beforeEach(async () => {
  api = await fakeApi()
  env = { SOCIALMCP_API_KEY: 'smcp_test', SOCIALMCP_BASE_URL: api.url }
})
afterEach(() => api.close())

const account = (over: Record<string, unknown> = {}) => ({
  id: 'acc_x',
  network: 'x',
  username: 'alice',
  displayName: 'Alice',
  avatarUrl: null,
  status: 'active',
  tokenExpiresAt: null,
  connectedAt: '2026-01-01T00:00:00.000Z',
  x: null,
  postingTimes: null,
  ...over,
})
const target = (over: Record<string, unknown> = {}) => ({
  id: 'tgt_1',
  accountId: 'acc_x',
  network: 'x',
  account: '@alice',
  status: 'pending',
  parts: [{ text: 'hello' }],
  url: null,
  partsPublished: 0,
  error: null,
  attempts: 0,
  nextAttemptAt: null,
  publishedAt: null,
  ...over,
})
const me = {
  user: { id: 'usr_1', name: 'Alice', email: 'alice@example.com', plan: 'free', role: 'user', paused: false },
  session: { limited: false },
  settings: { timezone: 'Europe/Berlin', locale: 'en', latePolicy: '2h', linkedinThreads: 'combine', defaultNetworks: null, approvalMode: 'auto' },
  accounts: [account()],
  connectableNetworks: ['x', 'linkedin'],
  plan: { plan: { id: 'free', name: 'Free' }, limits: {}, day: '', month: '', used: {} },
  billing: {},
}
const posts = () => api.seen.filter((s) => s.method === 'POST' && s.path === '/api/v1/posts')

describe('basics', () => {
  it('prints the version and help, and rejects unknown commands and flags with exit 2', async () => {
    const v = await run(['--version'])
    expect(v).toMatchObject({ code: 0, stdout: `socialmcp ${VERSION}\n` })
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
    expect(pkg.version).toBe(VERSION)
    expect(pkg.bin.socialmcp).toBe('dist/cli.js')

    const help = await run(['--help'])
    expect(help.code).toBe(0)
    expect(help.stdout).toContain('Usage: socialmcp <command>')
    expect((await run(['post', '--help'])).stdout).toContain('--idempotency-key')
    expect((await run(['help', 'slots', 'set'])).stdout).toContain('"09:00 mon-fri"')
    expect((await run(['posts', 'list', '-h'])).stdout).toContain('--status')

    const bad = await run(['pots'])
    expect(bad.code).toBe(2)
    expect(bad.stderr).toContain('Unknown command "pots"')
    const flag = await run(['post', 'hi', '--netwrok', 'x'], { env })
    expect(flag.code).toBe(2)
    expect(flag.stderr).toContain("Unknown option '--netwrok'")
    expect(api.seen).toHaveLength(0)
  })

  it('exits 3 with where to get a key when there is none', async () => {
    const r = await run(['posts', 'list'])
    expect(r.code).toBe(3)
    expect(r.stderr).toContain('Not logged in')
    expect(r.stderr).toContain('SOCIALMCP_API_KEY')
    expect(r.stderr).toContain('getsocialmcp.com/app/settings?section=developers')
    const j = await run(['posts', 'list', '--json'])
    expect(JSON.parse(j.stderr)).toEqual({ error: expect.objectContaining({ code: 'not_logged_in', exitCode: 3 }) })
    expect(j.stdout).toBe('')
  })

  it('sends the key and says it is the CLI on every request', async () => {
    api.on('GET', '/api/v1/accounts', { body: { accounts: [] } })
    expect((await run(['accounts', 'list'], { env })).code).toBe(0)
    const h = api.seen[0].headers
    expect(h.authorization).toBe('Bearer smcp_test')
    expect(h['x-socialmcp-client']).toBe(`cli/${VERSION}`)
    expect(h['user-agent']).toBe(`socialmcp-cli/${VERSION}`)
  })

  it('--api-key and --base-url beat the environment', async () => {
    const other = await fakeApi()
    other.on('GET', '/api/v1/networks', { body: { networks: [] } })
    const r = await run(['--api-key', 'smcp_flag', 'networks', '--base-url', other.url], { env })
    expect(r.code).toBe(0)
    expect(other.seen[0].headers.authorization).toBe('Bearer smcp_flag')
    expect(api.seen).toHaveLength(0)
    await other.close()
  })
})

describe('login', () => {
  it('checks the key, saves it readable by you alone, and later commands use it', async () => {
    api.on('GET', '/api/v1/me', { body: me })
    const dir = tempDir()
    const r = await run(['login', '--base-url', api.url], { env: { SOCIALMCP_CONFIG_DIR: dir }, input: 'smcp_saved\n' })
    expect(r.stderr).toBe('')
    expect(r.code).toBe(0)
    expect(r.stdout).toContain('Logged in as Alice')
    expect(api.seen[0].headers.authorization).toBe('Bearer smcp_saved')

    const file = join(dir, 'config.json')
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ apiKey: 'smcp_saved', baseUrl: api.url })
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600)

    const who = await run(['whoami'], { env: { SOCIALMCP_CONFIG_DIR: dir } })
    expect(who.code).toBe(0)
    expect(who.stdout).toContain('alice@example.com')
    expect(who.stdout).toContain(`Key from  ${file}`)
    expect(who.stdout).toContain('X @alice')
    expect(api.seen[1].headers.authorization).toBe('Bearer smcp_saved')

    // The environment variable wins over the saved key.
    await run(['whoami'], { env: { SOCIALMCP_CONFIG_DIR: dir, SOCIALMCP_API_KEY: 'smcp_env' } })
    expect(api.seen[2].headers.authorization).toBe('Bearer smcp_env')

    const out = await run(['logout'], { env: { SOCIALMCP_CONFIG_DIR: dir } })
    expect(out.stdout).toContain('Logged out')
    const after = await run(['whoami'], { env: { SOCIALMCP_CONFIG_DIR: dir } })
    expect(after.code).toBe(3)
  })

  it('saves nothing when the key is refused (exit 3)', async () => {
    api.on('GET', '/api/v1/me', { status: 401, body: { error: { code: 'invalid_api_key', message: 'Invalid API key.' } } })
    const dir = tempDir()
    const r = await run(['login', '--api-key', 'smcp_bad'], { env: { SOCIALMCP_CONFIG_DIR: dir, SOCIALMCP_BASE_URL: api.url } })
    expect(r.code).toBe(3)
    expect(r.stderr).toContain('That API key was refused. Nothing was saved.')
    expect(() => readFileSync(join(dir, 'config.json'))).toThrow()
  })
})

describe('post', () => {
  it('posts text now to the networks given, repeated or comma-separated, and prints where it went', async () => {
    api.on('POST', '/api/v1/posts', { body: post({ status: 'publishing', scheduledAt: new Date().toISOString(), targets: [target(), target({ network: 'linkedin', account: 'Alice A' })] }) })
    const r = await run(['post', 'Shipped dark mode', '-n', 'x,twitter', '--network', 'linkedin'], { env })
    expect(r.stderr).toBe('')
    expect(r.code).toBe(0)
    const body = posts()[0].json
    expect(body).toEqual({ text: 'Shipped dark mode', networks: ['x', 'x', 'linkedin'], idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/) })
    expect(r.stdout).toContain('Posting now to X @alice, LinkedIn Alice A')
    expect(r.stdout).toContain('pst_1')
  })

  it('schedules with --at: ISO with an offset, local ISO (in TZ), and relative times', async () => {
    api.on('POST', '/api/v1/posts', (s, res) => send(res, 201, post({ scheduledAt: s.json.scheduledAt ?? new Date().toISOString() })))
    await run(['post', 'a', '--at', '2030-01-05T09:00:00+02:00'], { env })
    await run(['post', 'b', '--at', '2030-01-05 09:00'], { env }) // Europe/Berlin, winter: UTC+1
    const before = Date.now()
    const r = await run(['post', 'c', '--at', '+2h', '--account', 'acc_x'], { env })
    expect(r.stdout).toMatch(/Scheduled for .* \(in 2 hours\) on/)
    const [a, b, c] = posts().map((s) => s.json)
    expect(a.scheduledAt).toBe('2030-01-05T07:00:00.000Z')
    expect(b.scheduledAt).toBe('2030-01-05T08:00:00.000Z')
    expect(Math.abs(new Date(c.scheduledAt).getTime() - (before + 2 * 36e5))).toBeLessThan(10_000)
    expect(c.accounts).toEqual(['acc_x'])

    const bad = await run(['post', 'd', '--at', 'someday'], { env })
    expect(bad.code).toBe(2)
    expect(bad.stderr).toContain("Can't read the time")
    expect(posts()).toHaveLength(3)
  })

  it('--next puts it in the next posting slot; --idempotency-key is passed through', async () => {
    api.on('POST', '/api/v1/posts', { body: post({ slotAt: '2030-01-01T09:00:00.000Z' }) })
    const r = await run(['post', 'Tip of the day', '--next', '--idempotency-key', 'release-v1.2.0'], { env })
    expect(r.code).toBe(0)
    expect(posts()[0].json).toEqual({ text: 'Tip of the day', postingTime: 'next', idempotencyKey: 'release-v1.2.0' })
    expect(r.stdout).toContain('in your posting slot')
    expect((await run(['post', 'x', '--next', '--at', '+1h'], { env })).code).toBe(2)
  })

  it('builds threads from --part, from a file split with --thread, and from stdin', async () => {
    api.on('POST', '/api/v1/posts', { body: post() })
    await run(['post', 'First', '--part', 'Second', '-p', 'Third'], { env })
    const dir = tempDir()
    const file = join(dir, 'release.md')
    writeFileSync(file, 'v1.2 is out 🧵\n---\nFaster sync\n---\nDark mode\n')
    await run(['post', '--file', file, '--thread'], { env })
    await run(['post', '-', '--thread'], { env, input: 'One\n\nTwo\n' })
    await run(['post', '-'], { env, input: 'Line one\n\nLine two\n' })
    const bodies = posts().map((s) => s.json)
    expect(bodies[0].parts).toEqual([{ text: 'First' }, { text: 'Second' }, { text: 'Third' }])
    expect(bodies[1].parts).toEqual([{ text: 'v1.2 is out 🧵' }, { text: 'Faster sync' }, { text: 'Dark mode' }])
    expect(bodies[2].parts).toEqual([{ text: 'One' }, { text: 'Two' }])
    expect(bodies[3]).toMatchObject({ text: 'Line one\n\nLine two' })

    const empty = await run(['post', '-'], { env, input: '   \n' })
    expect(empty.code).toBe(2)
    expect(empty.stderr).toContain('no text')
    const missing = await run(['post', '--file', join(dir, 'nope.md')], { env })
    expect(missing.code).toBe(2)
    expect(missing.stderr).toContain('no such file')
  })

  it('--override gives a network its own version, from text or @file', async () => {
    api.on('POST', '/api/v1/posts', { body: post() })
    const file = join(tempDir(), 'long.md')
    writeFileSync(file, 'The long LinkedIn version\n')
    await run(['post', 'Short', '--override', `linkedin=@${file}`, '--override', 'x=Short for X'], { env })
    expect(posts()[0].json.overrides).toEqual({ linkedin: [{ text: 'The long LinkedIn version' }], x: [{ text: 'Short for X' }] })
  })

  it('uploads images (multipart, with alt text) and attaches them to the first part', async () => {
    let n = 0
    api.on('POST', '/api/v1/media', (s, res) => send(res, 201, { id: `med_${++n}`, mime: 'image/png', size: s.body.length, alt: null }))
    api.on('POST', '/api/v1/posts', { body: post() })
    const dir = tempDir()
    writeFileSync(join(dir, 'a.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    const r = await run(['post', 'New look', '--image', join(dir, 'a.png'), '--alt', 'The new dashboard', '--image', 'https://example.com/b.png'], { env })
    expect(r.stderr).toBe('')
    expect(r.code).toBe(0)
    const [file, link] = api.seen.filter((s) => s.path === '/api/v1/media')
    expect(file.headers['content-type']).toMatch(/^multipart\/form-data/)
    expect(file.body.toString('latin1')).toContain('The new dashboard')
    expect(file.body.toString('latin1')).toContain('filename="a.png"')
    expect(link.json).toEqual({ url: 'https://example.com/b.png' })
    expect(posts()[0].json.parts).toEqual([{ text: 'New look', mediaIds: ['med_1', 'med_2'] }])
  })

  it('uploads a video in parts with no key on the upload link', async () => {
    api.on('POST', '/api/v1/uploads', (s, res) =>
      send(res, 201, { id: 'upl_1', mediaId: 'med_v', size: s.json.size, partSize: 4, parts: 3, uploadUrl: `${api.origin}/up/upl_1`, expiresAt: '2030-01-01T00:00:00Z' }),
    )
    api.on('PUT', /^\/up\/upl_1\/parts\/\d$/, { body: { ok: true } })
    api.on('POST', '/up/upl_1/complete', { body: { id: 'med_v', mime: 'video/mp4', size: 10, alt: 'Demo' } })
    api.on('POST', '/api/v1/posts', { body: post() })
    const file = join(tempDir(), 'demo.mp4')
    writeFileSync(file, '0123456789')
    const r = await run(['post', 'Demo', '--video', file, '--alt', 'Demo'], { env })
    expect(r.code).toBe(0)
    expect(api.seen.find((s) => s.path === '/api/v1/uploads')!.json).toEqual({ size: 10, alt: 'Demo' })
    const parts = api.seen.filter((s) => s.method === 'PUT')
    expect(parts.map((s) => s.body.toString())).toEqual(['0123', '4567', '89'])
    expect(parts.every((s) => !s.headers.authorization)).toBe(true)
    expect(posts()[0].json.parts).toEqual([{ text: 'Demo', mediaIds: ['med_v'] }])
  })

  it('--video sends a file with no extension as a video, in parts', async () => {
    api.on('POST', '/api/v1/uploads', (s, res) =>
      send(res, 201, { id: 'upl_2', mediaId: 'med_r', size: s.json.size, partSize: 8, parts: 1, uploadUrl: `${api.origin}/up/upl_2`, expiresAt: '2030-01-01T00:00:00Z' }),
    )
    api.on('PUT', '/up/upl_2/parts/1', { body: { ok: true } })
    api.on('POST', '/up/upl_2/complete', { body: { id: 'med_r', mime: 'video/mp4', size: 6, alt: null } })
    api.on('POST', '/api/v1/posts', { body: post() })
    const file = join(tempDir(), 'recording')
    writeFileSync(file, 'abcdef')
    const r = await run(['post', 'Demo', '--video', file], { env })
    expect(r.stderr).toBe('')
    expect(r.code).toBe(0)
    expect(api.seen.some((s) => s.path === '/api/v1/media')).toBe(false)
    expect(api.seen.filter((s) => s.method === 'PUT').map((s) => s.body.toString())).toEqual(['abcdef'])
    expect(posts()[0].json.parts).toEqual([{ text: 'Demo', mediaIds: ['med_r'] }])
  })

  it('refuses an empty file and an upload link that does not fit, before posting anything', async () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'empty.mp4'), '')
    const empty = await run(['post', 'Demo', '--video', join(dir, 'empty.mp4')], { env })
    expect(empty.code).not.toBe(0)
    expect(empty.stderr).toContain('empty.mp4 is empty')
    expect(api.seen).toHaveLength(0)

    api.on('POST', '/api/v1/uploads', { status: 201, body: { id: 'upl_9', mediaId: 'med_9', size: 999, partSize: 4, parts: 1, uploadUrl: `${api.origin}/up/upl_9`, expiresAt: 'z' } })
    writeFileSync(join(dir, 'demo.mp4'), '0123456789')
    const misfit = await run(['post', 'Demo', '--video', join(dir, 'demo.mp4')], { env })
    expect(misfit.code).not.toBe(0)
    expect(misfit.stderr).toContain("doesn't fit this file (10 bytes)")
    expect(api.seen.map((s) => `${s.method} ${s.path}`)).toEqual(['POST /api/v1/uploads'])
  })

  it('--image with a generic-looking file still goes by its extension: a .mp4 is sent as a video', async () => {
    api.on('POST', '/api/v1/uploads', (s, res) =>
      send(res, 201, { id: 'upl_8', mediaId: 'med_8', size: s.json.size, partSize: 8, parts: 1, uploadUrl: `${api.origin}/up/upl_8`, expiresAt: 'z' }),
    )
    api.on('PUT', '/up/upl_8/parts/1', { body: {} })
    api.on('POST', '/up/upl_8/complete', { body: { id: 'med_8', mime: 'video/mp4', size: 4, alt: null } })
    api.on('POST', '/api/v1/posts', { body: post() })
    const file = join(tempDir(), 'clip.mp4')
    writeFileSync(file, 'abcd')
    const r = await run(['post', 'Demo', '--image', file], { env })
    expect(r.stderr).toBe('')
    expect(r.code).toBe(0)
    expect(api.seen.some((s) => s.path === '/api/v1/media')).toBe(false)
    expect(posts()[0].json.parts).toEqual([{ text: 'Demo', mediaIds: ['med_8'] }])
  })

  it('--dry-run shows the request, sends nothing and needs no key', async () => {
    const r = await run(['post', 'Hello', '-n', 'x', '--at', '2030-01-05T09:00:00Z', '--image', 'shot.png', '--alt', 'A shot', '--dry-run'])
    expect(r.code).toBe(0)
    expect(JSON.parse(r.stdout)).toEqual({
      method: 'POST',
      path: '/posts',
      body: {
        parts: [{ text: 'Hello', mediaIds: ['<image: shot.png (alt: A shot)>'] }],
        networks: ['x'],
        scheduledAt: '2030-01-05T09:00:00.000Z',
        idempotencyKey: '<generated>',
      },
    })
    expect(r.stderr).toContain('nothing was sent')
  })

  it('--article publishes the text as an X Article: Markdown from a file, the title, and the cover uploaded first', async () => {
    const dir = tempDir()
    const body = '## The problem\n\nOur CI took **22 minutes**.\n\n- Cache the dependencies\n- Split the test suite'
    writeFileSync(join(dir, 'build-times.md'), `${body}\n`)
    writeFileSync(join(dir, 'cover.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    api.on('POST', '/api/v1/media', { status: 201, body: { id: 'med_cover', mime: 'image/png', size: 4, alt: null } })
    api.on('POST', '/api/v1/posts', { status: 201, body: post({ kind: 'article', targets: [target()] }) })

    const title = 'How we cut our build time in half'
    const r = await run(['post', '--file', join(dir, 'build-times.md'), '--article', title, '--cover', join(dir, 'cover.png'), '-n', 'x'], { env })
    expect(r.stderr).toBe('')
    expect(r.code).toBe(0)
    expect(api.seen.map((s) => `${s.method} ${s.path}`)).toEqual(['POST /api/v1/media', 'POST /api/v1/posts'])
    expect(posts()[0].json).toEqual({ text: body, article: { title, cover: 'med_cover' }, networks: ['x'], idempotencyKey: expect.any(String) })

    // No cover: just the title beside the text.
    await run(['post', '# Hello', '--article', 'Short one'], { env })
    expect(posts()[1].json).toEqual({ text: '# Hello', article: { title: 'Short one' }, idempotencyKey: expect.any(String) })

    const dry = await run(['post', '# Hello', '--article', 'Short one', '--cover', 'cover.png', '--dry-run'])
    expect(JSON.parse(dry.stdout).body).toEqual({ text: '# Hello', article: { title: 'Short one', cover: '<image: cover.png>' }, idempotencyKey: '<generated>' })
  })

  it('refuses an Article that is a thread, has --image, or a --cover with no --article, before sending anything', async () => {
    for (const args of [
      ['post', 'One', '--part', 'Two', '--article', 'T'],
      ['post', 'One\n\nTwo', '--thread', '--article', 'T'],
      ['post', 'One', '--article', 'T', '--image', 'shot.png'],
      ['post', 'One', '--cover', 'cover.png'],
      ['post', 'One', '--article', ' '],
      ['posts', 'edit', 'pst_1', '--article', 'New title'],
    ]) {
      const r = await run(args, { env })
      expect(r.code, args.join(' ')).toBe(2)
    }
    expect(api.seen).toEqual([])
  })

  it('--json prints the API response; --quiet prints only the id', async () => {
    const body = post({ id: 'pst_json', createdVia: 'cli', alsoCreated: [post({ id: 'pst_split' })] })
    api.on('POST', '/api/v1/posts', { body })
    const j = await run(['post', 'hi', '--json'], { env })
    expect(JSON.parse(j.stdout)).toEqual(body)
    const q = await run(['post', 'hi', '-q'], { env })
    expect(q.stdout).toBe('pst_json\npst_split\n')
  })

  it('--wait polls until every network has answered, and exits 8 when one failed', async () => {
    const going = post({ status: 'publishing', scheduledAt: new Date().toISOString(), targets: [target({ status: 'publishing' })] })
    api.on('POST', '/api/v1/posts', { body: going })
    api.on('GET', '/api/v1/posts/pst_1', { body: going }, 1)
    api.on('GET', '/api/v1/posts/pst_1', {
      body: post({ status: 'failed', targets: [target({ status: 'failed', error: { code: 'x_duplicate', message: 'X says this is a duplicate.' } })] }),
    })
    const r = await run(['post', 'hi', '--wait'], { env })
    expect(r.code).toBe(8)
    expect(r.stdout).toContain('✗ X @alice  failed: X says this is a duplicate.')
    expect(api.seen.filter((s) => s.method === 'GET')).toHaveLength(2)
  })
})

describe('errors', () => {
  it('prints the API message and exits with a code per kind of error', async () => {
    api.on('POST', '/api/v1/posts', { status: 422, body: { error: { code: 'too_long', message: 'Too long for X: 312 of 280 characters.', details: { network: 'x' } } } }, 1)
    api.on('POST', '/api/v1/posts', { status: 429, body: { error: { code: 'daily_limit', message: 'You reached today’s posting limit.' } } }, 1)
    api.on('GET', '/api/v1/posts/pst_x', { status: 404, body: { error: { code: 'post_not_found', message: 'No post with id pst_x.' } } })
    api.on('GET', '/api/v1/networks', { status: 503, body: 'down', headers: { 'retry-after': '0' } })

    const long = await run(['post', 'x'.repeat(312)], { env })
    expect(long.code).toBe(5)
    expect(long.stderr).toContain('Too long for X: 312 of 280 characters. (too_long)')
    expect(long.stderr).toContain('network: x')

    const limit = await run(['post', 'hi', '--json'], { env })
    expect(limit.code).toBe(6)
    expect(JSON.parse(limit.stderr)).toEqual({ error: { code: 'daily_limit', message: 'You reached today’s posting limit.', status: 429, exitCode: 6 } })
    expect(posts()).toHaveLength(2) // 429 is never retried

    expect((await run(['posts', 'get', 'pst_x'], { env })).code).toBe(4)

    const down = await run(['networks'], { env })
    expect(down.code).toBe(7)
    expect(api.seen.filter((s) => s.path === '/api/v1/networks')).toHaveLength(3) // retried twice
  })

  it('exits 7 when the API cannot be reached', async () => {
    const r = await run(['networks'], { env: { ...env, SOCIALMCP_BASE_URL: 'http://127.0.0.1:9/api/v1' } })
    expect(r.code).toBe(7)
    expect(r.stderr).toContain('Could not reach SocialMCP')
  })
})

describe('posts', () => {
  it('lists with filters, as a table, tab-separated when piped, or JSON; --all follows the cursor', async () => {
    api.on('GET', '/api/v1/posts', (s, res) =>
      send(res, 200, s.query.get('cursor') ? { posts: [post({ id: 'pst_2' })], nextCursor: null } : { posts: [post({ targets: [target()] })], nextCursor: 'c2' }),
    )
    const r = await run(['posts', 'list', '--status', 'scheduled,failed', '-s', 'missed', '--limit', '5'], { env })
    expect(r.code).toBe(0)
    expect(Object.fromEntries(api.seen[0].query)).toEqual({ status: 'scheduled,failed,missed', limit: '5' })
    expect(r.stdout.split('\n')[0].split('\t')).toEqual(['pst_1', 'scheduled', expect.stringContaining('2030'), 'X', 'hello'])

    const all = await run(['posts', 'list', '--all', '--json'], { env })
    expect(JSON.parse(all.stdout).posts.map((p: { id: string }) => p.id)).toEqual(['pst_1', 'pst_2'])
    expect(api.seen[2].query.get('cursor')).toBe('c2')
    expect((await run(['posts', 'list', '--limit', '0'], { env })).code).toBe(2)
  })

  it('--updated-since lists posts changed since a time, read like --from, on every page with --all', async () => {
    api.on('GET', '/api/v1/posts', (s, res) =>
      send(res, 200, s.query.get('cursor')
        ? { posts: [post({ id: 'pst_late', status: 'published', updatedAt: '2030-01-01T11:00:00.000Z' })], nextCursor: '' }
        : { posts: [post({ id: 'pst_fail', status: 'failed', updatedAt: '2030-01-01T10:00:00.000Z' })], nextCursor: 'c2' }),
    )
    const before = Date.now()
    const r = await run(['posts', 'list', '--updated-since', '-2h', '--status', 'published,failed', '--all', '--json'], { env })
    expect(r.stderr).toBe('')
    expect(r.code).toBe(0)
    expect(JSON.parse(r.stdout).posts.map((p: { id: string; updatedAt: string }) => `${p.id}@${p.updatedAt}`)).toEqual([
      'pst_fail@2030-01-01T10:00:00.000Z',
      'pst_late@2030-01-01T11:00:00.000Z',
    ])
    const since = api.seen.map((s) => s.query.get('updatedSince'))
    expect(since[0]).toBe(since[1])
    expect(Math.abs(new Date(since[0]!).getTime() - (before - 2 * 36e5))).toBeLessThan(10_000)
    expect(api.seen[1].query.get('cursor')).toBe('c2')

    // Local ISO is read in the user's time zone (TZ=Europe/Berlin here), as with --from.
    await run(['posts', 'list', '--updated-since', '2030-01-01T10:00'], { env })
    expect(api.seen[2].query.get('updatedSince')).toBe('2030-01-01T09:00:00.000Z')
    const bad = await run(['posts', 'list', '--updated-since', 'whenever'], { env })
    expect(bad.code).toBe(2)
    expect(api.seen).toHaveLength(3)

    const help = await run(['posts', 'list', '--help'], { env })
    expect(help.stdout).toContain('--updated-since <time>')
  })

  it('takes values that start with a dash after a space: --from -7d, --part "-50%…"', async () => {
    api.on('GET', '/api/v1/posts', { body: { posts: [], nextCursor: null } })
    api.on('POST', '/api/v1/posts', { body: post() })
    const before = Date.now()
    const r = await run(['posts', 'list', '--from', '-7d', '--json'], { env })
    expect(r.stderr).toBe('')
    expect(r.code).toBe(0)
    const from = new Date(api.seen[0].query.get('from')!).getTime()
    expect(Math.abs(from - (before - 7 * 864e5))).toBeLessThan(10_000)

    const p = await run(['post', 'Sale', '--part', '-50% off everything today'], { env })
    expect(p.code).toBe(0)
    expect(posts()[0].json.parts).toEqual([{ text: 'Sale' }, { text: '-50% off everything today' }])
  })

  it('gets, cancels, retries and edits', async () => {
    api.on('GET', '/api/v1/posts/pst_1', { body: post({ targets: [target({ status: 'published', url: 'https://x.com/alice/status/1' })], createdVia: 'cli' }) })
    api.on('POST', '/api/v1/posts/pst_1/cancel', { body: post({ status: 'canceled' }) })
    api.on('POST', '/api/v1/posts/pst_1/retry', { body: post({ status: 'publishing', targets: [target()] }) })
    api.on('PATCH', '/api/v1/posts/pst_1', { body: post() })

    const get = await run(['posts', 'get', 'pst_1'], { env })
    expect(get.stdout).toContain('https://x.com/alice/status/1')
    expect(get.stdout).not.toContain('article')
    expect(get.stdout).toContain('Made via cli')
    expect((await run(['posts', 'cancel', 'pst_1'], { env })).stdout).toContain('Canceled pst_1')
    expect((await run(['posts', 'retry', 'pst_1'], { env })).stdout).toContain('Retrying pst_1 on X @alice')

    await run(['posts', 'edit', 'pst_1', '--text', 'Fixed a typo', '--at', '2030-02-01T10:00:00Z'], { env })
    await run(['posts', 'edit', 'pst_1', '--next'], { env })
    const patches = api.seen.filter((s) => s.method === 'PATCH').map((s) => s.json)
    expect(patches).toEqual([{ text: 'Fixed a typo', scheduledAt: '2030-02-01T10:00:00.000Z' }, { postingTime: 'next' }])
    expect((await run(['posts', 'edit', 'pst_1'], { env })).code).toBe(2)

    // An Article: its new title goes on the part, beside the new text.
    await run(['posts', 'edit', 'pst_1', '--text', '# Shorter', '--article', 'A new title'], { env })
    expect(api.seen.filter((s) => s.method === 'PATCH').at(-1)!.json).toEqual({ parts: [{ text: '# Shorter', article: { title: 'A new title' } }] })
    expect((await run(['posts', 'get'], { env })).code).toBe(2)
  })

  it('shows an Article with its title', async () => {
    const part = { text: '## The problem', article: { title: 'How we cut our build time in half', cover: 'med_cover' }, mediaIds: ['med_cover'] }
    api.on('GET', '/api/v1/posts/pst_1', { body: post({ kind: 'article', parts: [part], targets: [target({ parts: [part] })] }) })
    const get = await run(['posts', 'get', 'pst_1'], { env })
    expect(get.stdout).toContain('pst_1  scheduled  article')
    expect(get.stdout).toContain('How we cut our build time in half  cover: med_cover\n\n## The problem')
  })

  it('delete asks first: without a terminal it needs --yes; --from-networks deletes the live copies too', async () => {
    api.on('DELETE', '/api/v1/posts/pst_1', {
      body: { deleted: true, deletedFrom: [{ network: 'x', accountId: 'acc_x', url: 'https://x.com/alice/status/1' }], stillLive: [] },
    })
    const refused = await run(['posts', 'delete', 'pst_1'], { env })
    expect(refused.code).toBe(2)
    expect(refused.stderr).toContain('--yes')
    expect(api.seen).toHaveLength(0)

    const r = await run(['posts', 'delete', 'pst_1', '--from-networks', '--yes'], { env })
    expect(r.code).toBe(0)
    expect(api.seen[0].query.get('fromNetworks')).toBe('true')
    expect(r.stdout).toContain('removed from X')
    await run(['posts', 'rm', 'pst_1', '-y'], { env })
    expect(api.seen[1].query.has('fromNetworks')).toBe(false)
  })
})

describe('accounts, networks and posting slots', () => {
  it('lists accounts and networks', async () => {
    api.on('GET', '/api/v1/accounts', { body: { accounts: [account({ postingTimes: [{ time: '09:00', days: ['mon', 'tue', 'wed', 'thu', 'fri'] }] })] } })
    api.on('GET', '/api/v1/networks', { body: { networks: [{ id: 'x', name: 'X', characterLimit: 280, threads: true, maxImages: 4, documents: false, articles: true }] } })
    expect((await run(['accounts', 'list'], { env })).stdout).toBe('acc_x\tX\t@alice\tactive\t09:00 mon-fri\n')
    expect((await run(['networks'], { env })).stdout).toBe('x\tX\t280\tyes\t4\tyes\n')
    expect(JSON.parse((await run(['accounts', 'ls', '--json'], { env })).stdout)[0].id).toBe('acc_x')
  })

  it('slots set reads plain slot specs; --network picks accounts; --none turns them off', async () => {
    api.on('GET', '/api/v1/accounts', { body: { accounts: [account(), account({ id: 'acc_li', network: 'linkedin' })] } })
    api.on('PUT', '/api/v1/posting-times', (s, res) => send(res, 200, { accounts: [account()], moved: 2, kept: 0 }))
    const r = await run(['slots', 'set', '09:00 mon-fri', '5:30pm sat,sun', '12:00'], { env })
    expect(r.code).toBe(0)
    expect(r.stdout).toContain('2 upcoming posts moved')
    const puts = () => api.seen.filter((s) => s.method === 'PUT').map((s) => s.json)
    expect(puts()[0]).toEqual({
      times: [
        { time: '09:00', days: ['mon', 'tue', 'wed', 'thu', 'fri'] },
        { time: '17:30', days: ['sat', 'sun'] },
        { time: '12:00', days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] },
      ],
    })
    await run(['slots', 'set', '9am weekdays', '--network', 'linkedin'], { env })
    expect(puts()[1]).toEqual({ times: [{ time: '09:00', days: ['mon', 'tue', 'wed', 'thu', 'fri'] }], accounts: ['acc_li'] })
    await run(['slots', 'set', '--none', '--account', 'acc_x'], { env })
    expect(puts()[2]).toEqual({ times: [], accounts: ['acc_x'] })
    expect((await run(['slots', 'set', '25:00'], { env })).code).toBe(2)
  })

  it('slots next asks for every connected account', async () => {
    api.on('GET', '/api/v1/accounts', { body: { accounts: [account(), account({ id: 'acc_li', network: 'linkedin', username: 'alice-li' })] } })
    api.on('GET', '/api/v1/posting-times/next', { body: { next: [{ at: '2030-01-07T08:00:00.000Z', accountIds: ['acc_x', 'acc_li'] }] } })
    const r = await run(['slots', 'next'], { env })
    expect(r.code).toBe(0)
    expect(api.seen[1].query.get('accounts')).toBe('acc_x,acc_li')
    expect(r.stdout).toContain('X @alice, LinkedIn @alice-li')
  })
})

describe('open', () => {
  it('makes a login link for the dashboard or a post, and opens it with $BROWSER', async () => {
    api.on('POST', '/api/v1/login-links', { body: { url: 'https://getsocialmcp.com/login/once', expiresAt: '2030-01-01T00:10:00Z' } })
    const p = await run(['open', 'pst_1', '--print'], { env })
    expect(p.stdout).toBe('https://getsocialmcp.com/login/once\n')
    expect(api.seen[0].json).toEqual({ path: '/app?post=pst_1' })

    if (process.platform === 'win32') return // $BROWSER is split on spaces, and node lives in "Program Files"
    const dir = tempDir()
    const opened = join(dir, 'opened')
    const browser = join(dir, 'browser.cjs')
    writeFileSync(browser, `require('fs').writeFileSync(${JSON.stringify(opened)}, process.argv[2])`)
    const r = await run(['open', 'settings'], { env: { ...env, BROWSER: `${process.execPath} ${browser}` } })
    expect(r.code).toBe(0)
    expect(api.seen[1].json).toEqual({ path: '/app/settings' })
    expect(readFileSync(opened, 'utf8')).toBe('https://getsocialmcp.com/login/once')
    expect(r.stdout).toContain('Opened the dashboard')
  })
})

describe('empty lists', () => {
  it('refuses --network "", --account "," and the like instead of meaning "default networks" or "every account"', async () => {
    api.on('GET', '/api/v1/accounts', { body: { accounts: [account()] } })
    for (const args of [
      ['post', 'hi', '--network', ''],
      ['post', 'hi', '--account', ','],
      ['post', 'hi', '-n', ' , '],
      ['slots', 'set', '09:00 mon-fri', '--account', ''],
      ['slots', 'set', '--none', '--network', ','],
      ['slots', 'next', '--account', ''],
      ['slots', 'list', '--network', ''],
      ['posts', 'list', '--status', ''],
      ['accounts', 'connect', ''],
    ]) {
      const r = await run(args, { env })
      expect(r.code, args.join(' ')).toBe(2)
    }
    expect((await run(['post', 'hi', '--network', ''], { env })).stderr).toContain('--network is empty')
    expect(api.seen).toHaveLength(0)
  })
})

describe('open developers', () => {
  it('says it opened the dashboard, not a post called "developers"', async () => {
    if (process.platform === 'win32') return // $BROWSER is split on spaces, and node lives in "Program Files"
    api.on('POST', '/api/v1/login-links', { body: { url: 'https://getsocialmcp.com/login/once', expiresAt: '2030-01-01T00:10:00Z' } })
    const browser = join(tempDir(), 'browser.cjs')
    writeFileSync(browser, '')
    const r = await run(['open', 'developers'], { env: { ...env, BROWSER: `${process.execPath} ${browser}` } })
    expect(r.code).toBe(0)
    expect(api.seen[0].json).toEqual({ path: '/app/settings?section=developers' })
    expect(r.stdout).toContain('Opened the dashboard')
  })
})

describe('color', () => {
  it('colors only when asked (FORCE_COLOR), and NO_COLOR always wins', async () => {
    api.on('GET', '/api/v1/posts/pst_1', { body: post() })
    expect((await run(['posts', 'get', 'pst_1'], { env })).stdout).not.toContain('\x1b[')
    expect((await run(['posts', 'get', 'pst_1'], { env: { ...env, FORCE_COLOR: '1' } })).stdout).toContain('\x1b[')
    expect((await run(['posts', 'get', 'pst_1'], { env: { ...env, FORCE_COLOR: '1', NO_COLOR: '1' } })).stdout).not.toContain('\x1b[')
    expect((await run(['posts', 'get', 'pst_1', '--no-color'], { env: { ...env, FORCE_COLOR: '1' } })).stdout).not.toContain('\x1b[')
  })
})

describe('warnings', () => {
  it('never shows Node experimental warnings to people', async () => {
    const { spawnSync } = await import('node:child_process')
    const { fileURLToPath } = await import('node:url')
    const url = new URL('../dist/cli.js', import.meta.url)
    const cli = fileURLToPath(url)
    // Load the CLI, then raise an experimental warning the way Node 18 does for File.
    const script = `process.argv=[process.argv[0], ${JSON.stringify(cli)}, '--version']; await import(${JSON.stringify(url.href)}); process.emitWarning('buffer.File is an experimental feature', 'ExperimentalWarning'); process.emitWarning('kept', 'DeprecationWarning')`
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' })
    expect(r.stderr).not.toContain('ExperimentalWarning')
    expect(r.stderr).toContain('DeprecationWarning')
  })
})
