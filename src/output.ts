/** Terminal output: color (only on a TTY, never with NO_COLOR), tables, dates. */

const env = process.env

function wantColor(stream: NodeJS.WriteStream): boolean {
  if ('NO_COLOR' in env && env.NO_COLOR !== '') return false
  if (env.FORCE_COLOR && env.FORCE_COLOR !== '0') return true
  return Boolean(stream.isTTY) && env.TERM !== 'dumb'
}

let colorOut = wantColor(process.stdout)
let colorErr = wantColor(process.stderr)

/** --no-color turns color off for this run. */
export function disableColor(): void {
  colorOut = colorErr = false
}

const paint = (open: number, close: number) => (s: string, err = false) =>
  (err ? colorErr : colorOut) ? `\x1b[${open}m${s}\x1b[${close}m` : s

export const c = {
  bold: paint(1, 22),
  dim: paint(2, 22),
  red: paint(31, 39),
  green: paint(32, 39),
  yellow: paint(33, 39),
  cyan: paint(36, 39),
}

export const out = (s = ''): void => void process.stdout.write(s + '\n')
export const err = (s = ''): void => void process.stderr.write(s + '\n')

export const isTTY = (): boolean => Boolean(process.stdout.isTTY)

export function json(value: unknown): void {
  out(JSON.stringify(value, null, 2))
}

export function success(s: string): void {
  out(`${c.green('✓')} ${s}`)
}

const ANSI = /\x1b\[[0-9;]*m/g
const width = (s: string) => [...s.replace(ANSI, '')].length

function truncate(s: string, max: number): string {
  const chars = [...s]
  return chars.length <= max ? s : chars.slice(0, Math.max(1, max - 1)).join('') + '…'
}

/**
 * A table. On a terminal: a header and aligned columns, the last column cut to fit. Piped: tab-separated
 * rows with no header, so `cut`/`awk` work (like gh).
 */
export function table(headers: string[], rows: string[][]): void {
  if (!isTTY()) {
    for (const r of rows) out(r.map((v) => v.replace(ANSI, '').replace(/\s+/g, ' ')).join('\t'))
    return
  }
  const widths = headers.map((h, i) => Math.max(width(h), ...rows.map((r) => width(r[i] ?? ''))))
  const cols = process.stdout.columns || 120
  const fixed = widths.slice(0, -1).reduce((a, b) => a + b + 2, 0)
  widths[widths.length - 1] = Math.max(10, Math.min(widths[widths.length - 1], cols - fixed))
  const line = (cells: string[]) =>
    cells
      .map((v, i) => {
        const last = i === cells.length - 1
        const s = last ? truncate(v.replace(/\s+/g, ' '), widths[i]) : v
        return last ? s : s + ' '.repeat(widths[i] - width(s))
      })
      .join('  ')
  out(c.dim(line(headers.map((h) => h.toUpperCase()))))
  for (const r of rows) out(line(r))
}

const STATUS_COLOR: Record<string, (s: string) => string> = {
  scheduled: c.cyan,
  pending: c.cyan,
  publishing: c.yellow,
  published: c.green,
  active: c.green,
  partial: c.yellow,
  missed: c.yellow,
  expiring: c.yellow,
  failed: c.red,
  expired: c.red,
  revoked: c.red,
  error: c.red,
  disconnected: c.dim,
  canceled: c.dim,
}

export const status = (s: string): string => (STATUS_COLOR[s] ?? ((x: string) => x))(s)

/** "Tue 2 Dec, 09:00" in this machine's timezone (with the year when it isn't this year). */
export function when(iso: string | null | undefined): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const sameYear = d.getFullYear() === new Date().getFullYear()
  const date = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return `${date.replace(',', '')}, ${time}`
}

/** "in 3 days", "5 minutes ago". */
export function relative(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return ''
  const ms = new Date(iso).getTime() - now
  const abs = Math.abs(ms)
  const units: [number, string][] = [
    [864e5, 'day'],
    [36e5, 'hour'],
    [6e4, 'minute'],
  ]
  for (const [size, name] of units) {
    if (abs >= size) {
      const n = Math.round(abs / size)
      const s = `${n} ${name}${n === 1 ? '' : 's'}`
      return ms > 0 ? `in ${s}` : `${s} ago`
    }
  }
  return ms > 0 ? 'in under a minute' : 'just now'
}

export const NETWORK_NAMES: Record<string, string> = {
  x: 'X',
  linkedin: 'LinkedIn',
  bluesky: 'Bluesky',
  facebook: 'Facebook',
  instagram: 'Instagram',
  threads: 'Threads',
  tiktok: 'TikTok',
}

export const networkName = (id: string): string => NETWORK_NAMES[id] ?? id

/** "X @alice" */
/** A post target's account as the API names it ("@alice" on X, a name on LinkedIn). */
export const targetLabel = (t: { network: string; account: string | null }): string =>
  t.account ? `${networkName(t.network)} ${t.account}` : networkName(t.network)

export function accountLabel(network: string, username: string | null | undefined): string {
  const name = username?.replace(/^@/, '')
  return name ? `${networkName(network)} @${name}` : networkName(network)
}
