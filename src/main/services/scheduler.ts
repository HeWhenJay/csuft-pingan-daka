import cron from 'node-cron'
import { EventEmitter } from 'node:events'
import { getSchedule, setSchedule, getOpenIds, addHistory, getSettings } from './persistence'
import { runCheckIn, isCheckInRunning, CheckInEvents } from './checkin-engine'
import { getIconPath } from './app-icon'
import type { CheckInHistory, CheckInResult, ScheduleConfig } from '../../shared/types'
import { Notification } from 'electron'

let currentJob: cron.ScheduledTask | null = null
let nextRunAt: string | null = null
let scheduleConfig: ScheduleConfig | null = null

// 用于通知前端调度状态变更
export const schedulerEvents = new EventEmitter<{
  scheduled: []
  completed: [history: CheckInHistory]
  error: [error: string]
}>()

function timeToCron(time: string, daysOfWeek: number[]): string {
  const [hour, minute] = time.split(':').map(Number)
  // 防止 empty daysOfWeek 生成无效 cron 表达式
  const days = daysOfWeek.length > 0 ? daysOfWeek.sort().join(',') : '0,1,2,3,4,5,6'
  return `${minute} ${hour} * * ${days}`
}

export function startScheduler(): void {
  scheduleConfig = getSchedule()
  if (!scheduleConfig.enabled) return

  const cronExpr = timeToCron(scheduleConfig.time, scheduleConfig.daysOfWeek)
  computeNextRun(scheduleConfig.time, scheduleConfig.daysOfWeek)

  currentJob = cron.schedule(
    cronExpr,
    async () => {
      await executeScheduledCheckIn()
    },
    { timezone: 'Asia/Shanghai' },
  )

  schedulerEvents.emit('scheduled')
}

export function stopScheduler(): void {
  if (currentJob) {
    currentJob.stop()
    currentJob = null
  }
  nextRunAt = null
  const cfg = getSchedule()
  cfg.nextRunAt = null
  setSchedule(cfg)
}

export function restartScheduler(): void {
  stopScheduler()
  startScheduler()
}

export function getSchedulerStatus(): { enabled: boolean; nextRunAt: string | null } {
  return {
    enabled: scheduleConfig?.enabled ?? false,
    nextRunAt,
  }
}

function computeNextRun(time: string, daysOfWeek: number[]): void {
  const [hour, minute] = time.split(':').map(Number)
  const now = new Date()
  // Align next-run calculation with Asia/Shanghai (UTC+8), matching node-cron timezone
  const shanghaiMs = now.getTime() + 8 * 3_600_000
  const shanghaiNow = new Date(shanghaiMs)
  const days = daysOfWeek.length > 0 ? [...daysOfWeek] : [0, 1, 2, 3, 4, 5, 6]
  const today = shanghaiNow.getUTCDay()
  const nowHour = shanghaiNow.getUTCHours()
  const nowMinute = shanghaiNow.getUTCMinutes()
  const sorted = days.sort((a, b) => a - b)
  let nextDay = sorted.find((d) =>
    d > today ||
    (d === today && (nowHour < hour || (nowHour === hour && nowMinute < minute)))
  )
  if (nextDay === undefined) nextDay = sorted[0]

  let daysUntil = nextDay - today
  if (daysUntil <= 0) {
    if (today === nextDay && (nowHour < hour || (nowHour === hour && nowMinute < minute))) {
      daysUntil = 0
    } else {
      daysUntil += 7
    }
  }

  const nextShanghaiUtc = Date.UTC(
    shanghaiNow.getUTCFullYear(),
    shanghaiNow.getUTCMonth(),
    shanghaiNow.getUTCDate() + daysUntil,
    hour - 8,
    minute,
    0,
    0,
  )
  nextRunAt = new Date(nextShanghaiUtc).toISOString()

  setSchedule({ ...getSchedule(), nextRunAt })
}

async function executeScheduledCheckIn(): Promise<void> {
  // 避免与手动签到并发
  if (isCheckInRunning()) {
    schedulerEvents.emit('error', '定时签到跳过：手动签到正在执行中。')
    return
  }

  const openIds = getOpenIds().filter((o) => o.isValid)
  if (openIds.length === 0) {
    schedulerEvents.emit('error', '没有有效的 OpenId，跳过定时签到。')
    return
  }

  const events = new EventEmitter<CheckInEvents>()
  const results: CheckInResult[] = []
  const submitted = new Set<string>()
  const errored = new Set<string>()

  events.on('start', (openid) => {
    const existing = results.find((r) => r.openId === openid)
    if (existing) { existing.status = 'running' }
  })

  events.on('signInResult', (openid, result) => {
    const existing = results.find((r) => r.openId === openid)
    if (existing) {
      existing.message = `登录成功: ${result.userName}`
      existing.userName = result.userName
      existing.accountNo = result.accountNo
      existing.schoolName = result.schoolName
    }
  })

  events.on('signTimeInvalid', (openid, start, end) => {
    const existing = results.find((r) => r.openId === openid)
    if (existing) {
      existing.status = 'time_invalid'
      existing.success = false
      existing.message = '未到打卡时间'
      existing.updatedAt = new Date().toISOString()
    }
  })

  events.on('signRecordResponse', (openid, success, windowKind) => {
    submitted.add(openid)
    const existing = results.find((r) => r.openId === openid)
    if (existing) {
      if (success) {
        if (windowKind === 'late') {
          existing.status = 'late_success'
          existing.success = true
          existing.message = '补打卡完成'
        } else {
          existing.status = 'success'
          existing.success = true
          existing.message = '打卡完成'
        }
      } else {
        existing.status = 'failed'
        existing.success = false
        existing.message = '签到失败'
      }
      existing.updatedAt = new Date().toISOString()
    }
  })

  events.on('noTask', (openid) => {
    const existing = results.find((r) => r.openId === openid)
    if (existing) {
      existing.status = 'failed'
      existing.success = false
      existing.message = '没有签到任务'
      existing.updatedAt = new Date().toISOString()
    }
  })

  events.on('alreadySigned', (openid, signTime) => {
    const existing = results.find((r) => r.openId === openid)
    if (existing) {
      existing.status = 'success'
      existing.success = true
      existing.message = signTime ? `已签到，签到时间：${signTime}` : '已签到'
      existing.signTime = signTime
      existing.updatedAt = new Date().toISOString()
    }
  })

  events.on('leave', (openid, statusName) => {
    const existing = results.find((r) => r.openId === openid)
    if (existing) {
      existing.status = 'leave'
      existing.success = true
      existing.message = `${statusName || '请假'}（无需签到）`
      existing.updatedAt = new Date().toISOString()
    }
  })

  events.on('cancelled', (openid) => {
    const existing = results.find((r) => r.openId === openid)
    if (existing) {
      existing.status = 'cancelled'
      existing.success = false
      existing.message = '已取消'
      existing.updatedAt = new Date().toISOString()
    }
  })

  events.on('finish', (openid) => {
    if (!submitted.has(openid) && !errored.has(openid)) {
      const existing = results.find((r) => r.openId === openid)
      if (existing && (existing.status === 'pending' || existing.status === 'running')) {
        existing.status = 'failed'
        existing.success = false
        existing.message = '未完成签到'
        existing.updatedAt = new Date().toISOString()
      }
    }
  })

  events.on('error', (openid, error) => {
    errored.add(openid)
    const msg = error instanceof Error ? error.message : String(error)
    schedulerEvents.emit('error', msg)
    const existing = results.find((r) => r.openId === openid)
    if (existing) { existing.status = 'failed'; existing.success = false; existing.message = msg; existing.updatedAt = new Date().toISOString() }
  })

  const openIdValues = openIds.map((o) => o.openId)
  for (const o of openIds) {
    results.push({ openId: o.openId, status: 'pending', success: false, message: '等待中...', taskName: '' })
  }

  await runCheckIn(openIdValues, events)

  const history: CheckInHistory = {
    id: Date.now().toString(36),
    timestamp: new Date().toISOString(),
    openIds: openIdValues,
    results,
  }
  addHistory(history)

  // 更新 lastRunAt 和 nextRunAt（只保存一次）
  const now = new Date().toISOString()
  const current = getSchedule()
  computeNextRun(current.time, current.daysOfWeek)
  setSchedule({
    ...current,
    lastRunAt: now,
    nextRunAt,
  })

  // 桌面通知
  const settings = getSettings()
  if (settings.enableNotifications && Notification.isSupported()) {
    const normalCount = results.filter((r) => r.status === 'success').length
    const lateCount = results.filter((r) => r.status === 'late_success').length
    const leaveCount = results.filter((r) => r.status === 'leave').length
    const failCount = results.filter(
      (r) => r.status !== 'success' && r.status !== 'late_success' && r.status !== 'leave',
    ).length
    const parts: string[] = []
    if (normalCount > 0) parts.push(`${normalCount} 个打卡完成`)
    if (lateCount > 0) parts.push(`${lateCount} 个补打卡完成`)
    if (leaveCount > 0) parts.push(`${leaveCount} 个已请假`)
    if (failCount > 0) parts.push(`${failCount} 个失败`)
    const body = parts.join('，') || '签到完成'
    new Notification({ title: 'CSUFT Safe Checkin', body, icon: getIconPath() }).show()
  }

  schedulerEvents.emit('completed', history)
}
