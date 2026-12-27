import Store from 'electron-store'
import type { SavedOpenId, CheckInHistory, ScheduleConfig, AppSettings, AppStore } from '../../shared/types'

const store = new Store<AppStore>({
  defaults: {
    openIds: [],
    schedule: {
      enabled: false,
      time: '22:00',
      daysOfWeek: [1, 2, 3, 4, 5, 6, 0],
      lastRunAt: null,
      nextRunAt: null,
    },
    settings: {
      minDelayMs: 1000,
      maxDelayMs: 3000,
      gpsOffsetMax: 0.001,
      enableNotifications: true,
      minimizeToTray: true,
      autoLaunch: false,
    },
    checkInHistory: [],
  },
})

function normalizeOpenId(record: Record<string, unknown>): SavedOpenId | null {
  if (typeof record.openId !== 'string' || record.openId.trim() === '') {
    return null
  }

  return {
    id: typeof record.id === 'string' && record.id ? record.id : Date.now().toString(36),
    openId: record.openId,
    nickname: typeof record.nickname === 'string' ? record.nickname : '',
    accountNo: typeof record.accountNo === 'string' ? record.accountNo : '',
    userName: typeof record.userName === 'string' ? record.userName : '',
    schoolName: typeof record.schoolName === 'string' ? record.schoolName : '',
    createdAt: typeof record.createdAt === 'string' ? record.createdAt : new Date().toISOString(),
    lastUsedAt: typeof record.lastUsedAt === 'string' ? record.lastUsedAt : new Date().toISOString(),
    isValid: Boolean(record.isValid),
  }
}

export function getOpenIds(): SavedOpenId[] {
  const raw = store.get('openIds', []) as unknown as Record<string, unknown>[]
  return raw.map(normalizeOpenId).filter((o): o is SavedOpenId => o !== null)
}

export function saveOpenId(data: SavedOpenId): void {
  const normalized = normalizeOpenId(data as unknown as Record<string, unknown>)
  if (!normalized) return
  const list = getOpenIds()
  const idx = list.findIndex((o) => o.openId === normalized.openId)
  if (idx >= 0) {
    list[idx] = normalized
  } else {
    list.push(normalized)
  }
  store.set('openIds', list)
}

export function deleteOpenId(id: string): void {
  const list = getOpenIds().filter((o) => o.id !== id)
  store.set('openIds', list)
}

export function getSchedule(): ScheduleConfig {
  return store.get('schedule') as ScheduleConfig
}

export function setSchedule(config: ScheduleConfig): void {
  store.set('schedule', config)
}

export function getSettings(): AppSettings {
  return store.get('settings') as AppSettings
}

export function setSettings(settings: Partial<AppSettings>): AppSettings {
  const current = getSettings()
  const updated = { ...current, ...settings }
  store.set('settings', updated)
  return updated
}

export function getHistory(): CheckInHistory[] {
  return store.get('checkInHistory', []) as CheckInHistory[]
}

export function addHistory(entry: CheckInHistory): void {
  const list = getHistory()
  list.unshift(entry)
  // 最多保留 200 条
  if (list.length > 200) list.length = 200
  store.set('checkInHistory', list)
}

export function clearHistory(): void {
  store.set('checkInHistory', [])
}
