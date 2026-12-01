import { describe, expect, it } from 'vitest'
import { run } from './run.js'

/**
 * Runs the built CLI against a real SocialMCP API when SOCIALMCP_TEST_API_KEY is set (and
 * SOCIALMCP_TEST_BASE_URL, e.g. http://localhost:8787/api/v1). Posts are scheduled 30+ days out and
 * deleted: nothing goes live.
 */
const key = process.env.SOCIALMCP_TEST_API_KEY

describe.skipIf(!key)('live API', () => {
  const env = { SOCIALMCP_API_KEY: key, SOCIALMCP_BASE_URL: process.env.SOCIALMCP_TEST_BASE_URL }
  const cli = async (...args: string[]) => {
    const r = await run(args, { env })
    if (r.code !== 0) throw new Error(`socialmcp ${args.join(' ')} exited ${r.code}: ${r.stderr}`)
    return r
  }
  const cliJson = async (...args: string[]) => JSON.parse((await cli(...args, '--json')).stdout)

  it('schedules a post marked as made with the CLI, edits, finds, cancels and deletes it', async () => {
    const me = await cliJson('whoami')
    expect(me.user.id).toBeTruthy()
    const [account] = await cliJson('accounts', 'list')
    expect(account, 'the test user needs a connected account').toBeTruthy()

    // Clear what an earlier, interrupted run left behind.
    const { posts: left } = await cliJson('posts', 'list', '--status', 'scheduled,canceled', '--all')
    for (const p of left) if (p.parts[0]?.text.startsWith('CLI live test')) await cli('posts', 'delete', p.id, '--yes')

    const when = new Date(Date.now() + 31 * 864e5)
    when.setUTCSeconds(0, 0)
    const created = await cliJson('post', 'CLI live test (never published)', '--account', account.id, '--at', when.toISOString())
    const later = new Date(when.getTime() + 3600e3).toISOString()
    let again: { id: string } | undefined
    try {
      expect(created.status).toBe('scheduled')
      expect(created.createdVia).toBe('cli')
      expect(new Date(created.scheduledAt).getTime()).toBe(when.getTime())

      // The same idempotency key returns the same post instead of a second one.
      again = await cliJson('post', 'CLI live test 2', '-a', account.id, '--at', later, '--idempotency-key', `cli-live-${created.id}`)
      const repeat = await cliJson('post', 'CLI live test 2', '-a', account.id, '--at', later, '--idempotency-key', `cli-live-${created.id}`)
      expect(repeat.id).toBe(again!.id)

      // The API's own checks come back as exit 5 with its message.
      const tooLong = await run(['post', `CLI live test ${'x'.repeat(300)}`, '-a', account.id, '--at', '+40d'], { env })
      expect(tooLong.code).toBe(5)
      expect(tooLong.stderr).toMatch(/error .+\(\w+\)/)

      const got = await cliJson('posts', 'get', created.id)
      expect(got.createdVia).toBe('cli')
      const human = await cli('posts', 'get', created.id)
      expect(human.stdout).toContain('Made via cli')

      const beforeEdit = new Date(Date.now() - 1000).toISOString()
      const edited = await cliJson('posts', 'edit', created.id, '--text', 'CLI live test, edited')
      expect(edited.parts[0].text).toBe('CLI live test, edited')

      // --updated-since finds the post that just changed.
      const changed = await cliJson('posts', 'list', '--updated-since', beforeEdit, '--all')
      expect(changed.posts.map((p: { id: string }) => p.id)).toContain(created.id)
      expect(changed.posts.every((p: { updatedAt: string }) => p.updatedAt >= beforeEdit)).toBe(true)

      const from = new Date(when.getTime() - 864e5).toISOString()
      const to = new Date(when.getTime() + 864e5).toISOString()
      const found = await cliJson('posts', 'list', '--from', from, '--to', to, '--all')
      expect(found.posts.map((p: { id: string }) => p.id)).toContain(created.id)

      expect((await cliJson('posts', 'cancel', created.id)).status).toBe('canceled')
    } finally {
      for (const id of [created.id, again?.id]) if (id) await cli('posts', 'delete', id, '--yes')
    }
    expect((await run(['posts', 'get', created.id], { env })).code).toBe(4)
  })

  it('sets posting slots and finds the next one', async () => {
    const [account] = await cliJson('accounts', 'list')
    const set = await cliJson('slots', 'set', '09:00 mon-fri', '17:30 sat,sun', '--account', account.id)
    expect(set.accounts[0].postingTimes).toEqual([
      { time: '09:00', days: ['mon', 'tue', 'wed', 'thu', 'fri'] },
      { time: '17:30', days: ['sat', 'sun'] },
    ])
    const next = await cliJson('slots', 'next', '--account', account.id)
    expect(next[0].accountIds).toContain(account.id)
    expect(new Date(next[0].at).getTime()).toBeGreaterThan(Date.now())
    expect((await cli('slots', 'list')).stdout).toContain('09:00 mon-fri; 17:30 sat,sun')
    await cliJson('slots', 'set', '--none', '--account', account.id)
  })

  it('makes a dashboard login link', async () => {
    const link = await cliJson('open')
    expect(link.url).toMatch(/^https?:\/\//)
  })
})
