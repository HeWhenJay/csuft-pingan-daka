import { describe, expect, it } from 'vitest'
import { getCheckInWindow, getTaskSignWindow } from './checkinWindow'

describe('getCheckInWindow', () => {
  it('keeps the normal sign-in window at 21:00 inclusive and 22:30 exclusive', () => {
    expect(getCheckInWindow(new Date('2026-07-24T13:00:00Z')).kind).toBe('normal')
    expect(getCheckInWindow(new Date('2026-07-24T14:29:59Z')).kind).toBe('normal')
    expect(getCheckInWindow(new Date('2026-07-24T14:30:00Z')).kind).toBe('late')
  })

  it('keeps the late sign-in window open through 23:30 inclusive', () => {
    expect(getCheckInWindow(new Date('2026-07-24T15:30:00Z')).kind).toBe('late')
    expect(getCheckInWindow(new Date('2026-07-24T15:30:01Z')).kind).toBe('closed')
  })
})

describe('getTaskSignWindow', () => {
  it('uses the server task times and keeps the late boundary inclusive', () => {
    expect(
      getTaskSignWindow(
        '2026-07-24',
        '21:05:00',
        '22:25:00',
        new Date('2026-07-24T13:05:00Z'),
      ),
    ).toBe('normal')
    expect(
      getTaskSignWindow(
        '2026-07-24',
        '21:05:00',
        '22:25:00',
        new Date('2026-07-24T14:25:00Z'),
      ),
    ).toBe('late')
    expect(
      getTaskSignWindow(
        '2026-07-24',
        '21:05:00',
        '22:25:00',
        new Date('2026-07-24T15:30:00Z'),
      ),
    ).toBe('late')
    expect(
      getTaskSignWindow(
        '2026-07-24',
        '21:05:00',
        '22:25:00',
        new Date('2026-07-24T15:30:01Z'),
      ),
    ).toBe('closed')
  })
})
