import { readFile, stat } from 'node:fs/promises'
import type { Article, CreatedPost, Network, Overrides, Part, Post, PostCreateParams, PostStatus, PostUpdateParams, SocialMCP } from '@socialmcp/sdk'
import { type Global, client, confirm, parse, readStdin } from '../context.js'
import { CliError, EXIT, usage } from '../errors.js'
import { c, err, json, networkName, out, relative, status, success, table, targetLabel, when } from '../output.js'
import { parseWhen } from '../time.js'

const g = (values: Record<string, any>): Global => ({ json: !!values.json, apiKey: values['api-key'], baseUrl: values['base-url'] })

/**
 * "x,linkedin" and repeated flags → ['x', 'linkedin']. A flag that was given but names nothing (`--network ""`,
 * `--account ,`) is a usage error: sent as nothing, it would mean "default networks" or "every account".
 */
export function list(v: string[] | string | undefined, flag?: string): string[] {
  const items = (Array.isArray(v) ? v : v !== undefined ? [v] : []).flatMap((s) => s.split(',')).map((s) => s.trim()).filter(Boolean)
  if (v !== undefined && !items.length) throw usage(`${flag ? `--${flag}` : 'The list'} is empty.`, flag ? `Leave out --${flag}, or name at least one.` : undefined)
  return items
}

const ALIASES: Record<string, string> = { twitter: 'x', 'x.com': 'x' }
export const networks = (v: string[] | undefined, flag = 'network'): Network[] =>
  list(v, flag).map((n) => (ALIASES[n.toLowerCase()] ?? n.toLowerCase()) as Network)

/** Split a thread: on lines that are just `---`, or (with none) on blank lines. */
export function splitThread(text: string): string[] {
  const bySeparator = text.split(/^[ \t]*---[ \t]*$/m)
  const chunks = bySeparator.length > 1 ? bySeparator : text.split(/\n[ \t]*\n/)
  return chunks.map((s) => s.trim()).filter(Boolean)
}

async function readText(source: string): Promise<string> {
  if (source === '-') return readStdin()
  try {
    return await readFile(source, 'utf8')
  } catch (e) {
    throw usage(`Can't read ${source}: ${(e as NodeJS.ErrnoException).code === 'ENOENT' ? 'no such file' : (e as Error).message}`)
  }
}

/** The post's parts from the text argument, --file, stdin and --part. */
async function collectParts(values: Record<string, any>, positionals: string[], required: boolean): Promise<string[] | undefined> {
  if (positionals.length > 1) throw usage('Put the post in quotes: one text argument.', 'e.g. socialmcp post "Shipped v2 today" (use --part for a thread).')
  if (positionals.length && values.file) throw usage('Give the text or --file, not both.')
  let text: string | undefined
  if (positionals[0] !== undefined) text = positionals[0] === '-' ? await readStdin() : positionals[0]
  if (values.file) text = await readText(values.file)
  const parts: string[] = []
  if (text !== undefined) {
    text = text.replace(/\s+$/, '')
    if (values.thread) parts.push(...splitThread(text))
    else if (text.trim()) parts.push(text)
  }
  for (const p of (values.part as string[] | undefined) ?? []) {
    if (!p.trim()) throw usage('A --part is empty.')
    parts.push(p)
  }
  if (!parts.length) {
    if (required || text !== undefined) throw usage('The post has no text.', 'e.g. socialmcp post "Shipped v2 today", or --file notes.md, or - to read stdin.')
    return undefined
  }
  return parts
}

function timing(values: Record<string, any>): { scheduledAt?: string; postingTime?: 'next' } {
  if (values.at && values.next) throw usage('Use --at or --next, not both.')
  if (values.next) return { postingTime: 'next' }
  if (values.at) return { scheduledAt: parseWhen(values.at).toISOString() }
  return {}
}

async function overridesFrom(values: Record<string, any>): Promise<Overrides | undefined> {
  const items = (values.override as string[] | undefined) ?? []
  if (!items.length) return undefined
  const result: Overrides = {}
  for (const item of items) {
    const i = item.indexOf('=')
    if (i < 1) throw usage(`Can't read --override "${item}".`, 'Write network=text, e.g. --override "linkedin=A longer version" or linkedin=@notes.md')
    const [network] = networks([item.slice(0, i)], 'override')
    let text = item.slice(i + 1)
    if (text.startsWith('@')) text = (await readText(text.slice(1))).replace(/\s+$/, '')
    const parts = values.thread ? splitThread(text) : [text]
    ;(result as Record<string, Part[]>)[network] = parts.map((t) => ({ text: t }))
  }
  return result
}

interface MediaItem {
  kind: 'image' | 'video'
  source: string
  alt?: string
}

/**
 * --article "Title" makes the post an X Article: the text is its body in Markdown. An Article is one part, and
 * its images are written in the text, so the flags that build threads or attach media don't go with it.
 */
function articleFrom(values: Record<string, any>, texts: string[] | undefined, media: MediaItem[] = []): { title: string; cover?: string } | undefined {
  const title = values.article as string | undefined
  if (title === undefined) {
    if (values.cover !== undefined) throw usage('--cover is the cover image of an Article.', 'Add --article "Its title", or use --image for a post.')
    return undefined
  }
  if (!title.trim()) throw usage('--article is empty.', 'Give the Article its title: --article "How we cut our build time in half".')
  if (values.thread || (texts && texts.length > 1)) throw usage('An Article is one piece of text, not a thread.', 'Leave out --thread and --part.')
  if (media.length) throw usage('An Article takes a --cover, not --image or --video.', 'Images in the text are written in Markdown: ![What it shows](media id).')
  return { title: title.trim(), ...(values.cover !== undefined ? { cover: values.cover } : {}) }
}

/** The Article as the API takes it: a cover given as a file or link is uploaded first, and its id sent. */
async function uploadCover(social: SocialMCP, article: { title: string; cover?: string }, quiet: boolean): Promise<Article> {
  if (article.cover === undefined) return { title: article.title }
  return { title: article.title, cover: await upload(social, { kind: 'image', source: article.cover }, quiet) }
}

function mediaFrom(parsed: { values: Record<string, any>; tokens: { kind: string; name?: string; value?: string }[] }): MediaItem[] {
  const items: MediaItem[] = parsed.tokens
    .filter((t) => t.kind === 'option' && (t.name === 'image' || t.name === 'video'))
    .map((t) => ({ kind: t.name as 'image' | 'video', source: t.value! }))
  const alts = (parsed.values.alt as string[] | undefined) ?? []
  if (alts.length > items.length) throw usage('More --alt than images and videos.', '--alt describes each --image/--video in the order given.')
  alts.forEach((a, i) => (items[i].alt = a))
  if (items.filter((m) => m.kind === 'video').length > 1) throw usage('One video per post.')
  if (items.some((m) => m.kind === 'video') && items.some((m) => m.kind === 'image')) throw usage('A post takes images or one video, not both.')
  return items
}

async function upload(social: SocialMCP, m: MediaItem, quiet: boolean): Promise<string> {
  if (/^https?:\/\//i.test(m.source)) return (await social.media.create({ url: m.source, alt: m.alt })).id
  const info = await stat(m.source).catch(() => null)
  if (!info?.isFile()) throw usage(`Can't find the ${m.kind} ${m.source}.`)
  if (!quiet && process.stderr.isTTY) err(c.dim(`Uploading ${m.source}…`, true))
  // --video says it's a video, whatever the file is called (a screen recording with no extension).
  const contentType = m.kind === 'video' ? (/\.(mov|qt)$/i.test(m.source) ? 'video/quicktime' : 'video/mp4') : undefined
  return (await social.media.upload(m.source, { alt: m.alt, ...(contentType ? { contentType } : {}) })).id
}

const POST_OPTIONS = {
  network: { type: 'string', short: 'n', multiple: true },
  account: { type: 'string', short: 'a', multiple: true },
  at: { type: 'string' },
  next: { type: 'boolean' },
  thread: { type: 'boolean' },
  part: { type: 'string', short: 'p', multiple: true },
  file: { type: 'string', short: 'f' },
  image: { type: 'string', multiple: true },
  video: { type: 'string', multiple: true },
  alt: { type: 'string', multiple: true },
  override: { type: 'string', multiple: true },
  article: { type: 'string' },
  cover: { type: 'string' },
  'idempotency-key': { type: 'string' },
  'dry-run': { type: 'boolean' },
  wait: { type: 'boolean', short: 'w' },
  quiet: { type: 'boolean', short: 'q' },
} as const

/** socialmcp post "text" */
export async function create(args: string[]): Promise<number | void> {
  const parsed = parse(args, POST_OPTIONS, 'post')
  const { values, positionals } = parsed
  const texts = (await collectParts(values, positionals, true))!
  const media = mediaFrom(parsed)
  const overrides = await overridesFrom(values)
  const article = articleFrom(values, texts, media)
  const params: PostCreateParams = {
    ...(media.length || texts.length > 1 ? { parts: texts.map((text) => ({ text })) } : { text: texts[0] }),
    ...(article ? { article: { title: article.title } } : {}),
    ...(values.network !== undefined ? { networks: networks(values.network) } : {}),
    ...(values.account !== undefined ? { accounts: list(values.account, 'account') } : {}),
    ...timing(values),
    ...(overrides ? { overrides } : {}),
    ...(values['idempotency-key'] ? { idempotencyKey: values['idempotency-key'] } : {}),
  }

  if (values['dry-run']) {
    const body = {
      ...params,
      ...(media.length
        ? { parts: params.parts!.map((p, i) => (i === 0 ? { ...p, mediaIds: media.map((m) => `<${m.kind}: ${m.source}${m.alt ? ` (alt: ${m.alt})` : ''}>`) } : p)) }
        : {}),
      ...(article?.cover !== undefined ? { article: { title: article.title, cover: `<image: ${article.cover}>` } } : {}),
      idempotencyKey: params.idempotencyKey ?? '<generated>',
    }
    if (values.json) return json({ dryRun: true, method: 'POST', path: '/posts', body })
    err(c.dim('Dry run: nothing was sent. This is the request:', true))
    return json({ method: 'POST', path: '/posts', body })
  }

  const social = await client(g(values))
  if (media.length) {
    const ids: string[] = []
    for (const m of media) ids.push(await upload(social, m, !!values.quiet || !!values.json))
    params.parts![0].mediaIds = ids
  }
  if (article) params.article = await uploadCover(social, article, !!values.quiet || !!values.json)

  let created: CreatedPost = await social.posts.create(params)
  const all: Post[] = [created, ...(created.alsoCreated ?? [])]
  if (values.wait) {
    for (let i = 0; i < all.length; i++) all[i] = await waitFor(social, all[i])
    created = { ...all[0], ...(created.alsoCreated ? { alsoCreated: all.slice(1) } : {}) }
  }

  if (values.json) json(created)
  else if (values.quiet) for (const p of all) out(p.id)
  else for (const p of all) printCreated(p, !!values.wait)

  if (values.wait && all.some((p) => p.status === 'failed' || p.status === 'partial' || p.status === 'missed')) return EXIT.POST_FAILED
}

const DONE: PostStatus[] = ['published', 'partial', 'failed', 'missed', 'canceled']

/** Poll a post that's going out now until every network has answered (up to 5 minutes). */
async function waitFor(social: SocialMCP, post: Post): Promise<Post> {
  const start = Date.now()
  const goingOutNow = () => post.status === 'publishing' || (post.status === 'scheduled' && new Date(post.scheduledAt).getTime() <= Date.now() + 5000)
  while (!DONE.includes(post.status) && goingOutNow() && !post.needsApproval) {
    if (Date.now() - start > 300_000) throw new CliError(`Still posting after 5 minutes. Check it with \`socialmcp posts get ${post.id}\`.`, EXIT.UNAVAILABLE, 'wait_timeout')
    await new Promise((r) => setTimeout(r, Date.now() - start < 10_000 ? 1000 : 3000))
    post = await social.posts.get(post.id)
  }
  return post
}

const targetsLabel = (p: Post) => p.targets.map((t) => targetLabel(t)).join(', ') || '-'

function printCreated(p: Post, waited: boolean): void {
  const where = targetsLabel(p)
  if (p.needsApproval) success(`Saved for ${where}. ${c.yellow('Waiting for your approval in the dashboard.')}`)
  else if (p.status === 'scheduled' && new Date(p.scheduledAt).getTime() > Date.now() + 5000)
    success(`Scheduled for ${c.bold(when(p.scheduledAt))} ${c.dim(`(${relative(p.scheduledAt)})`)}${p.slotAt ? c.dim(' in your posting slot') : ''} on ${where}`)
  else if (!waited) success(`Posting now to ${where}`)
  if (waited && DONE.includes(p.status)) printTargets(p)
  out(c.dim(`  ${p.id} · socialmcp posts get ${p.id}`))
}

function printTargets(p: Post): void {
  for (const t of p.targets) {
    const label = targetLabel(t)
    if (t.status === 'published') out(`${c.green('✓')} ${label}  ${t.url ?? ''}`)
    else if (t.status === 'failed' || t.status === 'missed')
      out(`${c.red('✗')} ${label}  ${status(t.status)}${t.error ? `: ${t.error.message ?? t.error.code} ${c.dim(`(${t.error.code})`)}` : ''}`)
    else out(`  ${label}  ${status(t.status)}`)
  }
}

/** Full view of one post. */
function printPost(p: Post): void {
  const kind = p.kind === 'thread' ? `thread, ${p.parts.length} parts` : p.kind === 'article' ? 'article' : 'post'
  out(`${c.bold(p.id)}  ${status(p.status)}  ${c.dim(kind)}`)
  const at = p.publishedAt ?? p.scheduledAt
  out(`${p.publishedAt ? 'Posted   ' : 'When     '}${when(at)} ${c.dim(`(${relative(at)})`)}${p.slotAt ? c.dim(' · posting slot') : ''}`)
  out(`Made via ${p.createdVia}${p.createdByAgent ? ` (${p.createdByAgent})` : ''}`)
  if (p.needsApproval) out(c.yellow('Waiting for approval in the dashboard'))
  if (p.splitFrom) out(c.dim(`Split from ${p.splitFrom}`))
  out()
  p.parts.forEach((part, i) => {
    if (p.parts.length > 1) out(c.dim(`[${i + 1}/${p.parts.length}]`))
    if (part.article) out(`${c.bold(part.article.title)}${part.article.cover ? c.dim(`  cover: ${part.article.cover}`) : ''}\n`)
    out(part.text)
    if (part.mediaIds?.length) out(c.dim(`media: ${part.mediaIds.join(', ')}`))
    if (i < p.parts.length - 1) out()
  })
  out()
  for (const t of p.targets) {
    out(`${targetLabel(t)}  ${status(t.status)}${t.partsPublished && p.parts.length > 1 ? c.dim(` ${t.partsPublished}/${p.parts.length}`) : ''}`)
    if (t.url) out(`  ${t.url}`)
    if (t.error) out(`  ${c.red(t.error.message ?? t.error.code)} ${c.dim(`(${t.error.code})`)}`)
    if (t.nextAttemptAt && t.attempts > 0) out(c.dim(`  next try ${when(t.nextAttemptAt)}`))
  }
}

const id = (positionals: string[], command: string): string => {
  if (positionals.length !== 1) throw usage(`Give one post id: socialmcp posts ${command} <id>`)
  return positionals[0]
}

export async function listPosts(args: string[]): Promise<void> {
  const { values, positionals } = parse(
    args,
    {
      status: { type: 'string', short: 's', multiple: true },
      limit: { type: 'string', short: 'L' },
      from: { type: 'string' },
      to: { type: 'string' },
      'updated-since': { type: 'string' },
      cursor: { type: 'string' },
      all: { type: 'boolean' },
    },
    'posts list',
  )
  if (positionals.length) throw usage(`posts list takes no arguments (got "${positionals[0]}").`)
  const limit = values.limit === undefined ? (values.all ? 100 : 20) : Number(values.limit)
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw usage('--limit is a number from 1 to 500.')
  const params = {
    status: list(values.status, 'status') as PostStatus[],
    limit,
    from: values.from ? parseWhenLoose(values.from) : undefined,
    to: values.to ? parseWhenLoose(values.to) : undefined,
    updatedSince: values['updated-since'] ? parseWhenLoose(values['updated-since']) : undefined,
  }
  const social = await client(g(values))
  let posts: Post[]
  let nextCursor: string | null = null
  if (values.all) {
    posts = []
    for await (const p of social.posts.listAll(params)) posts.push(p)
  } else {
    const page = await social.posts.list({ ...params, cursor: values.cursor })
    posts = page.posts
    nextCursor = page.nextCursor
  }
  if (values.json) return json({ posts, nextCursor })
  if (!posts.length) {
    if (process.stdout.isTTY) out(c.dim('No posts.'))
    return
  }
  table(
    ['id', 'status', 'when', 'networks', 'text'],
    posts.map((p) => [
      p.id,
      status(p.status),
      when(p.publishedAt ?? p.scheduledAt),
      [...new Set(p.targets.map((t) => networkName(t.network)))].join(',') || '-',
      (p.parts[0]?.text ?? '') + (p.parts.length > 1 ? ` (+${p.parts.length - 1})` : ''),
    ]),
  )
  if (nextCursor && process.stdout.isTTY) out(c.dim(`More: socialmcp posts list --cursor ${nextCursor} (or --all)`))
}

/** --from/--to/--updated-since: any time we can read, past or future. */
function parseWhenLoose(s: string): string {
  if (/^(today|yesterday)$/i.test(s.trim())) {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    if (/^y/i.test(s.trim())) d.setDate(d.getDate() - 1)
    return d.toISOString()
  }
  const rel = /^-(\d+)\s*([mhdw])/i.exec(s.trim())
  if (rel) return new Date(Date.now() - +rel[1] * { m: 6e4, h: 36e5, d: 864e5, w: 7 * 864e5 }[rel[2].toLowerCase() as 'm']).toISOString()
  return parseWhen(s).toISOString()
}

export async function getPost(args: string[]): Promise<void> {
  const { values, positionals } = parse(args, {}, 'posts get')
  const post = await (await client(g(values))).posts.get(id(positionals, 'get'))
  if (values.json) return json(post)
  printPost(post)
}

export async function cancelPost(args: string[]): Promise<void> {
  const { values, positionals } = parse(args, {}, 'posts cancel')
  const post = await (await client(g(values))).posts.cancel(id(positionals, 'cancel'))
  if (values.json) return json(post)
  success(`Canceled ${post.id} ${c.dim(`(${post.status})`)}`)
}

export async function retryPost(args: string[]): Promise<void> {
  const { values, positionals } = parse(args, {}, 'posts retry')
  const post = await (await client(g(values))).posts.retry(id(positionals, 'retry'))
  if (values.json) return json(post)
  success(`Retrying ${post.id} on ${targetsLabel(post)}`)
}

export async function deletePost(args: string[]): Promise<void> {
  const { values, positionals } = parse(args, { 'from-networks': { type: 'boolean' }, yes: { type: 'boolean', short: 'y' } }, 'posts delete')
  const postId = id(positionals, 'delete')
  const fromNetworks = !!values['from-networks']
  await confirm(
    fromNetworks ? `Delete ${postId} here and from every network it went out on? This can't be undone.` : `Delete ${postId}?`,
    values.yes,
  )
  const r = await (await client(g(values))).posts.delete(postId, fromNetworks ? { fromNetworks: true } : {})
  if (values.json) return json(r)
  success(`Deleted ${postId}`)
  for (const l of r.deletedFrom) out(`  removed from ${networkName(l.network)} ${c.dim(l.url ?? '')}`)
  for (const l of r.stillLive)
    out(`  ${c.yellow(`still live on ${networkName(l.network)}`)} ${c.dim(l.url ?? '')}${fromNetworks ? '' : c.dim(' (add --from-networks to delete it there too)')}`)
}

export async function editPost(args: string[]): Promise<void> {
  const { values, positionals } = parse(
    args,
    {
      text: { type: 'string', short: 't' },
      file: { type: 'string', short: 'f' },
      part: { type: 'string', short: 'p', multiple: true },
      thread: { type: 'boolean' },
      at: { type: 'string' },
      next: { type: 'boolean' },
      override: { type: 'string', multiple: true },
      article: { type: 'string' },
      cover: { type: 'string' },
    },
    'posts edit',
  )
  const postId = id(positionals, 'edit')
  if (values.text !== undefined && values.file) throw usage('Give --text or --file, not both.')
  const texts = await collectParts(values, values.text !== undefined ? [values.text] : [], false)
  // New text alone keeps an Article's title and cover. A new title or cover is sent with the text it belongs to.
  const article = articleFrom(values, texts)
  if (article && !texts) throw usage("An Article's title and cover are sent with its text.", 'Add --text or --file with the Article.')
  const patch: PostUpdateParams = {
    ...(texts ? (texts.length > 1 || article ? { parts: texts.map((text) => ({ text })) } : { text: texts[0] }) : {}),
    ...timing(values),
  }
  const overrides = await overridesFrom(values)
  if (overrides) patch.overrides = overrides
  if (!Object.keys(patch).length) throw usage('Nothing to change.', 'Pass --text, --file, --part, --article, --at, --next or --override.')
  const social = await client(g(values))
  if (article) patch.parts![0].article = await uploadCover(social, article, !!values.json)
  const post = await social.posts.update(postId, patch)
  if (values.json) return json(post)
  success(`Updated ${post.id}: ${status(post.status)} for ${when(post.scheduledAt)} ${c.dim(`(${relative(post.scheduledAt)})`)}`)
}
