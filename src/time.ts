import { usage } from './errors.js'

/**
 * Read a time from the command line. Always takes ISO 8601; also a few plain forms, read in this
 * machine's timezone (set TZ to change it):
 *
 *   2027-12-06T09:00:00Z   2027-12-06T09:00+01:00   2027-12-06 09:00 (local)
 *   +30m  +2h  +3d  +1w    in 2 hours
 *   9am  17:30             (the next time it comes round)
 *   today 17:30   tomorrow 9am   monday 9:30am   fri 14:00
 */
export function parseWhen(input: string, now: Date = new Date()): Date {
  const s = input.trim().toLowerCase().replace(/\s+/g, ' ')
  if (s === 'now') return now

  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[t ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?)?(z|[+-]\d{2}:?\d{2})?$/.exec(s)
  if (iso) {
    const [, y, mo, d, h, mi, sec = '0', frac = '0', zone] = iso
    if (h === undefined) throw usage(`"${input}" has no time of day.`, `Add one, e.g. ${y}-${mo}-${d}T09:00`)
    // Date.parse quietly rolls 2026-02-30 over to March, and new Date() rolls 10:75 over to 11:15.
    const daysInMonth = new Date(Date.UTC(+y, +mo, 0)).getUTCDate()
    if (+mo < 1 || +mo > 12 || +d < 1 || +d > daysInMonth || +h > 23 || +mi > 59 || +sec > 59) throw bad(input)
    if (zone) {
      const t = Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${sec.padStart(2, '0')}.${frac.padEnd(3, '0').slice(0, 3)}${zone === 'z' ? 'Z' : zone.replace(/^([+-]\d{2})(\d{2})$/, '$1:$2')}`)
      if (!Number.isNaN(t)) return new Date(t)
    } else {
      const local = new Date(+y, +mo - 1, +d, +h, +mi, +sec, +frac.padEnd(3, '0').slice(0, 3))
      if (local.getMonth() === +mo - 1 && local.getDate() === +d) return local
    }
    throw bad(input)
  }

  const rel = /^(?:\+|in )(\d+) ?(m|mins?|minutes?|h|hrs?|hours?|d|days?|w|weeks?)$/.exec(s)
  if (rel) {
    const n = +rel[1]
    const unit = rel[2][0]
    const ms = unit === 'm' ? 6e4 : unit === 'h' ? 36e5 : unit === 'd' ? 864e5 : 7 * 864e5
    return new Date(now.getTime() + n * ms)
  }

  const m = /^(?:(today|tomorrow|mon|tue|wed|thu|fri|sat|sun)[a-z]*,? (?:at )?)?(\d{1,2})(?::(\d{2}))? ?(am|pm)?$/.exec(s)
  if (m && (m[1] || m[3] !== undefined || m[4])) {
    const [, day, hh, mm = '0', ampm] = m
    let hour = +hh
    if (ampm) {
      if (hour < 1 || hour > 12) throw bad(input)
      hour = (hour % 12) + (ampm === 'pm' ? 12 : 0)
    }
    if (hour > 23 || +mm > 59) throw bad(input)
    const at = new Date(now)
    at.setHours(hour, +mm, 0, 0)
    if (day === 'today') {
      if (at <= now) throw usage(`${input} has already passed.`)
    } else if (day === 'tomorrow') {
      at.setDate(at.getDate() + 1)
    } else if (day) {
      const target = DAYS.indexOf(day)
      let ahead = (target - at.getDay() + 7) % 7
      if (ahead === 0 && at <= now) ahead = 7
      at.setDate(at.getDate() + ahead)
    } else if (at <= now) {
      at.setDate(at.getDate() + 1)
    }
    return at
  }

  throw bad(input)
}

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

const bad = (input: string) =>
  usage(`Can't read the time "${input}".`, 'Use ISO 8601 (2027-12-06T09:00:00Z), +2h, "tomorrow 9am" or "fri 17:30".')
