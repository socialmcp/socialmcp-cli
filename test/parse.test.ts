import { describe, expect, it } from 'vitest'
import { splitThread } from '../src/commands/posts.js'
import { formatDays, parseSlot } from '../src/slots.js'
import { parseWhen } from '../src/time.js'

// vitest.config.ts sets TZ=Europe/Berlin. 2030-01-02 is a Wednesday.
const now = new Date('2030-01-02T10:15:00+01:00')
const at = (s: string) => parseWhen(s, now).toISOString()

describe('parseWhen', () => {
  it('reads ISO 8601, with an offset or in local time', () => {
    expect(at('2030-01-05T09:00:00Z')).toBe('2030-01-05T09:00:00.000Z')
    expect(at('2030-01-05T09:00+05:30')).toBe('2030-01-05T03:30:00.000Z')
    expect(at('2030-01-05T09:00:00.250-0500')).toBe('2030-01-05T14:00:00.250Z')
    expect(at('2030-07-05 09:00')).toBe('2030-07-05T07:00:00.000Z') // summer: UTC+2
    expect(() => at('2030-01-05')).toThrow('no time of day')
    expect(() => at('2030-02-30T09:00')).toThrow("Can't read")
  })

  it('refuses dates and times that do not exist instead of rolling them over', () => {
    for (const bad of ['2030-02-30T09:00:00Z', '2030-02-29T09:00+01:00', '2030-04-31T09:00Z', '2030-01-05T09:60:00Z', '2030-01-05 10:75', '2030-13-01T09:00Z', '2030-01-05T24:30Z'])
      expect(() => at(bad), bad).toThrow("Can't read")
    expect(at('2028-02-29T09:00:00Z')).toBe('2028-02-29T09:00:00.000Z') // a leap year
  })

  it('reads relative times', () => {
    expect(at('+30m')).toBe('2030-01-02T09:45:00.000Z')
    expect(at('+2h')).toBe('2030-01-02T11:15:00.000Z')
    expect(at('in 3 days')).toBe('2030-01-05T09:15:00.000Z')
    expect(at('+1w')).toBe('2030-01-09T09:15:00.000Z')
  })

  it('reads today, tomorrow, weekdays and bare times as the next time they come round', () => {
    expect(at('tomorrow 9am')).toBe('2030-01-03T08:00:00.000Z')
    expect(at('tomorrow at 17:30')).toBe('2030-01-03T16:30:00.000Z')
    expect(at('today 5pm')).toBe('2030-01-02T16:00:00.000Z')
    expect(() => at('today 9am')).toThrow('already passed')
    expect(at('fri 9:30am')).toBe('2030-01-04T08:30:00.000Z')
    expect(at('Monday 9am')).toBe('2030-01-07T08:00:00.000Z')
    expect(at('wed 9am')).toBe('2030-01-09T08:00:00.000Z') // today, but passed: next week
    expect(at('wed 11:00')).toBe('2030-01-02T10:00:00.000Z')
    expect(at('9am')).toBe('2030-01-03T08:00:00.000Z')
    expect(at('12pm')).toBe('2030-01-02T11:00:00.000Z')
    expect(at('12am')).toBe('2030-01-02T23:00:00.000Z')
    expect(() => at('tomorrow')).toThrow()
    expect(() => at('13pm')).toThrow()
    expect(() => at('soon')).toThrow()
  })
})

describe('parseSlot', () => {
  it('reads a time and days', () => {
    expect(parseSlot('09:00 mon-fri')).toEqual({ time: '09:00', days: ['mon', 'tue', 'wed', 'thu', 'fri'] })
    expect(parseSlot('17:30 sat,sun')).toEqual({ time: '17:30', days: ['sat', 'sun'] })
    expect(parseSlot('8pm Monday, Wednesday, Friday')).toEqual({ time: '20:00', days: ['mon', 'wed', 'fri'] })
    expect(parseSlot('9am weekends')).toEqual({ time: '09:00', days: ['sat', 'sun'] })
    expect(parseSlot('12:00').days).toHaveLength(7)
    expect(parseSlot('7:05 fri-mon')).toEqual({ time: '07:05', days: ['mon', 'fri', 'sat', 'sun'] })
    expect(parseSlot('10:00 tue to thu').days).toEqual(['tue', 'wed', 'thu'])
    for (const bad of ['9', '24:00', '9:60 mon', '09:00 funday', 'noon']) expect(() => parseSlot(bad)).toThrow()
  })

  it('writes days back compactly', () => {
    expect(formatDays(['mon', 'tue', 'wed', 'thu', 'fri'])).toBe('mon-fri')
    expect(formatDays(['sat', 'sun'])).toBe('sat,sun')
    expect(formatDays(['mon', 'wed', 'thu', 'fri', 'sun'])).toBe('mon,wed-fri,sun')
    expect(formatDays(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])).toBe('daily')
  })
})

describe('splitThread', () => {
  it('splits on --- lines, else on blank lines', () => {
    expect(splitThread('a\n---\nb\n\nstill b\n --- \nc')).toEqual(['a', 'b\n\nstill b', 'c'])
    expect(splitThread('a\n\n\nb\n  \nc')).toEqual(['a', 'b', 'c'])
    expect(splitThread('just one')).toEqual(['just one'])
  })
})
