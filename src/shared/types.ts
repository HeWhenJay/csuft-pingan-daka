// 共享类型定义

export interface SavedOpenId {
  id: string
  openId: string
  nickname: string
  accountNo: string
  userName: string
  schoolName: string
  createdAt: string
  lastUsedAt: string
  isValid: boolean
}

export type CheckInResultStatus = 'pending' | 'running' | 'success' | 'late_success' | 'leave' | 'failed' | 'time_invalid' | 'cancelled'

export interface CheckInResult {
  openId: string
  status: CheckInResultStatus
  success: boolean
  message: string
  taskName: string
  userName?: string
  accountNo?: string
  schoolName?: string
  signTime?: string
  updatedAt?: string
}

export interface CheckInHistory {
  id: string
  timestamp: string
  openIds: string[]
  results: CheckInResult[]
}

export type WeeklyCheckInDayState = 'success' | 'missed' | 'pending'

export interface WeeklyCheckInDay {
  dateKey: string
  month: number
  day: number
  weekday: number
  state: WeeklyCheckInDayState
  successCount: number
  attemptCount: number
}

const shanghaiDateFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

function getShanghaiDateParts(value: Date): { year: number; month: number; day: number } {
  const parts = shanghaiDateFormatter.formatToParts(value)
  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, Number(part.value)]),
  ) as Record<'year' | 'month' | 'day', number>

  return { year: values.year, month: values.month, day: values.day }
}

function formatDateKey(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function toShanghaiDateKey(value: string | Date): string | null {
  const date = typeof value === 'string' ? new Date(value) : value
  if (Number.isNaN(date.getTime())) return null

  const { year, month, day } = getShanghaiDateParts(date)
  return formatDateKey(year, month, day)
}

function calendarDateFromKey(dateKey: string): Date {
  const [year, month, day] = dateKey.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day))
}

function addCalendarDays(date: Date, amount: number): Date {
  const next = new Date(date.getTime())
  next.setUTCDate(next.getUTCDate() + amount)
  return next
}

function calendarDateToKey(date: Date): string {
  return formatDateKey(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
}

export function buildWeeklyCheckInDays(
  history: CheckInHistory[],
  now: Date = new Date(),
): WeeklyCheckInDay[] {
  const todayKey = toShanghaiDateKey(now)
  if (!todayKey) return []

  const todayCalendarDate = calendarDateFromKey(todayKey)
  const mondayOffset = (todayCalendarDate.getUTCDay() + 6) % 7
  const weekStart = addCalendarDays(todayCalendarDate, -mondayOffset)

  const days = Array.from({ length: 7 }, (_, index) => {
    const calendarDate = addCalendarDays(weekStart, index)
    const dateKey = calendarDateToKey(calendarDate)
    return {
      dateKey,
      month: calendarDate.getUTCMonth() + 1,
      day: calendarDate.getUTCDate(),
      weekday: index + 1,
      state: 'pending' as WeeklyCheckInDayState,
      successCount: 0,
      attemptCount: 0,
    }
  })

  const dayByKey = new Map(days.map((day) => [day.dateKey, day]))
  for (const entry of history) {
    const dateKey = toShanghaiDateKey(entry.timestamp)
    const day = dateKey ? dayByKey.get(dateKey) : undefined
    if (!day) continue

    day.attemptCount += entry.results.length
    day.successCount += entry.results.filter(
      (result) =>
        result.status === 'success' ||
        result.status === 'late_success' ||
        result.status === 'leave',
    ).length
  }

  return days.map((day) => ({
    ...day,
    state: day.successCount > 0
      ? 'success'
      : day.dateKey < todayKey
        ? 'missed'
        : 'pending',
  }))
}

export interface ScheduleConfig {
  enabled: boolean
  time: string // "HH:MM" UTC+8
  daysOfWeek: number[] // 0=Sun .. 6=Sat
  lastRunAt: string | null
  nextRunAt: string | null
}

export interface AppSettings {
  minDelayMs: number
  maxDelayMs: number
  gpsOffsetMax: number
  enableNotifications: boolean
  minimizeToTray: boolean
  autoLaunch: boolean
}

export interface AppStore {
  openIds: SavedOpenId[]
  schedule: ScheduleConfig
  settings: AppSettings
  checkInHistory: CheckInHistory[]
}
