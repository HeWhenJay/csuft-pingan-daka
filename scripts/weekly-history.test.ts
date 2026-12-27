import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  buildWeeklyCheckInDays,
  type CheckInHistory,
  type CheckInResultStatus,
} from '../src/shared/types.js'

const createHistory = (timestamp: string, statuses: CheckInResultStatus[]): CheckInHistory => ({
  id: timestamp,
  timestamp,
  openIds: statuses.map((_, index) => `openid-${index}`),
  results: statuses.map((status, index) => ({
    openId: `openid-${index}`,
    status,
    success: status === 'success' || status === 'late_success',
    message: status,
    taskName: '安全打卡',
  })),
})

describe('buildWeeklyCheckInDays', () => {
  it('uses Monday through Sunday in Asia/Shanghai and marks past empty days as missed', () => {
    const days = buildWeeklyCheckInDays([], new Date('2026-07-22T01:00:00.000Z'))

    assert.deepEqual(days.map((day) => day.dateKey), [
      '2026-07-20',
      '2026-07-21',
      '2026-07-22',
      '2026-07-23',
      '2026-07-24',
      '2026-07-25',
      '2026-07-26',
    ])
    assert.deepEqual(days.map((day) => day.state), [
      'missed',
      'missed',
      'pending',
      'pending',
      'pending',
      'pending',
      'pending',
    ])
  })

  it('treats normal and late success as success evidence, including UTC-to-Shanghai date rollover', () => {
    const history = [
      createHistory('2026-07-20T03:00:00.000Z', ['success']),
      createHistory('2026-07-21T23:30:00.000Z', ['late_success']),
      createHistory('2026-07-21T08:00:00.000Z', ['failed']),
    ]
    const days = buildWeeklyCheckInDays(history, new Date('2026-07-22T01:00:00.000Z'))

    assert.equal(days[0].state, 'success')
    assert.equal(days[2].state, 'success')
    assert.equal(days[2].successCount, 1)
    assert.equal(days[2].attemptCount, 1)
  })

  it('keeps today pending for failures and turns it missed after the Shanghai date changes', () => {
    const history = [createHistory('2026-07-22T10:00:00.000Z', ['failed', 'cancelled'])]

    const duringToday = buildWeeklyCheckInDays(history, new Date('2026-07-22T15:59:00.000Z'))
    const afterMidnight = buildWeeklyCheckInDays(history, new Date('2026-07-22T16:01:00.000Z'))

    assert.equal(duringToday[2].state, 'pending')
    assert.equal(afterMidnight[2].state, 'missed')
  })

  it('uses one day cell for multiple attempts and preserves an explicit success count', () => {
    const history = [
      createHistory('2026-07-21T01:00:00.000Z', ['failed']),
      createHistory('2026-07-21T03:00:00.000Z', ['success', 'late_success']),
    ]
    const days = buildWeeklyCheckInDays(history, new Date('2026-07-22T01:00:00.000Z'))

    assert.equal(days.length, 7)
    assert.equal(days[1].state, 'success')
    assert.equal(days[1].successCount, 2)
    assert.equal(days[1].attemptCount, 3)
  })

  it('keeps the weekly sequence continuous across a month boundary', () => {
    const days = buildWeeklyCheckInDays([], new Date('2026-08-02T01:00:00.000Z'))

    assert.deepEqual(days.map((day) => day.dateKey), [
      '2026-07-27',
      '2026-07-28',
      '2026-07-29',
      '2026-07-30',
      '2026-07-31',
      '2026-08-01',
      '2026-08-02',
    ])
  })
})
