export type CheckInWindowKind = 'normal' | 'late' | 'closed'

export interface CheckInWindowResult {
  kind: CheckInWindowKind
  message: string
}

/**
 * Determine the current check-in time window based on Asia/Shanghai time.
 *
 * Rules (UTC+8):
 *   normal: 21:00:00 <= now < 22:30:00  → 打卡完成
 *   late:   22:30:00 <= now <= 23:30:00 → 补打卡完成
 *   closed: otherwise                    → 未到打卡时间
 */
export function getCheckInWindow(now: Date = new Date()): CheckInWindowResult {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  const parts = formatter.formatToParts(now)
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0')
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0')
  const second = Number(parts.find((p) => p.type === 'second')?.value ?? '0')
  const totalSeconds = hour * 3600 + minute * 60 + second

  const NORMAL_START = 21 * 3600           // 21:00:00
  const NORMAL_END = 22 * 3600 + 30 * 60   // 22:30:00
  const LATE_END = 23 * 3600 + 30 * 60     // 23:30:00

  if (totalSeconds >= NORMAL_START && totalSeconds < NORMAL_END) {
    return { kind: 'normal', message: '打卡完成' }
  }
  if (totalSeconds >= NORMAL_END && totalSeconds <= LATE_END) {
    return { kind: 'late', message: '补打卡完成' }
  }
  return { kind: 'closed', message: '未到打卡时间' }
}

/**
 * Compute sign window kind from server-returned task times (UTC+8).
 * Normal: signStartTime <= now < signEndTime
 * Late:   signEndTime <= now <= 23:30:00
 * Closed: otherwise
 */
export function getTaskSignWindow(
  signDate: string,
  signStartTime: string,
  signEndTime: string,
  now: Date = new Date(),
): CheckInWindowKind {
  try {
    const normalStart = new Date(`${signDate}T${signStartTime}+08:00`)
    const normalEnd = new Date(`${signDate}T${signEndTime}+08:00`)
    const lateEnd = new Date(`${signDate}T23:30:00+08:00`)
    if (Number.isNaN(normalStart.getTime()) || Number.isNaN(normalEnd.getTime())) {
      return getCheckInWindow(now).kind
    }
    if (now >= normalStart && now < normalEnd) return 'normal'
    if (now >= normalEnd && now <= lateEnd) return 'late'
    return 'closed'
  } catch {
    return 'closed'
  }
}
