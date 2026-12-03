import type { PostingTime, Weekday } from '@socialmcp/sdk'
import { usage } from './errors.js'

export const WEEK: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

/**
 * Read a posting slot: a time, then the days (every day when left out).
 *
 *   "09:00 mon-fri"   "17:30 sat,sun"   "9am weekdays"   "12:00 daily"   "8:15pm mon,wed,fri"
 */
export function parseSlot(spec: string): PostingTime {
  const s = spec.trim().toLowerCase().replace(/\s+/g, ' ')
  const m = /^(\d{1,2})(?::(\d{2}))? ?(am|pm)?(?: (?:on |every )?(.+))?$/.exec(s)
  if (!m) throw badSlot(spec)
  const [, hh, mm = '00', ampm, daysPart] = m
  let hour = +hh
  if (ampm) {
    if (hour < 1 || hour > 12) throw badSlot(spec)
    hour = (hour % 12) + (ampm === 'pm' ? 12 : 0)
  } else if (m[2] === undefined) {
    throw badSlot(spec)
  }
  if (hour > 23 || +mm > 59) throw badSlot(spec)
  return { time: `${String(hour).padStart(2, '0')}:${mm}`, days: parseDays(daysPart ?? 'daily', spec) }
}

function parseDays(s: string, spec: string): Weekday[] {
  const words: Record<string, Weekday[]> = {
    daily: WEEK,
    'every day': WEEK,
    everyday: WEEK,
    day: WEEK,
    weekdays: WEEK.slice(0, 5),
    weekday: WEEK.slice(0, 5),
    weekends: WEEK.slice(5),
    weekend: WEEK.slice(5),
  }
  if (words[s]) return words[s]
  const days = new Set<Weekday>()
  for (const item of s.replace(/ ?(-|to) ?/g, '-').split(/ ?, ?| /).filter(Boolean)) {
    const [a, b] = item.split('-').map((d) => day(d, spec))
    if (!b) {
      days.add(a)
      continue
    }
    // A range, wrapping round the week if need be (fri-mon).
    for (let i = WEEK.indexOf(a); ; i = (i + 1) % 7) {
      days.add(WEEK[i])
      if (WEEK[i] === b) break
    }
  }
  return WEEK.filter((d) => days.has(d))
}

function day(s: string | undefined, spec: string): Weekday {
  const d = WEEK.find((w) => s && s.length >= 2 && (w.startsWith(s) || s.startsWith(w)))
  if (!d) throw badSlot(spec)
  return d
}

const badSlot = (spec: string) =>
  usage(`Can't read the posting slot "${spec}".`, 'Write a time and days, e.g. "09:00 mon-fri", "17:30 sat,sun" or "9am daily".')

/** "mon-fri", "sat,sun", "daily" */
export function formatDays(days: Weekday[]): string {
  const idx = WEEK.map((d) => days.includes(d))
  if (idx.every(Boolean)) return 'daily'
  const runs: string[] = []
  for (let i = 0; i < 7; i++) {
    if (!idx[i]) continue
    let j = i
    while (j + 1 < 7 && idx[j + 1]) j++
    runs.push(j - i >= 2 ? `${WEEK[i]}-${WEEK[j]}` : WEEK.slice(i, j + 1).join(','))
    i = j
  }
  return runs.join(',')
}

export const formatSlot = (t: PostingTime): string => `${t.time} ${formatDays(t.days)}`
