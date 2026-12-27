import type { CheckInHistoryEntry } from '../api/types'

const STORAGE_KEYS = {
  OPEN_ID: 'safecheckin_openid',
  NICKNAME: 'safecheckin_nickname',
  SETTINGS: 'safecheckin_settings',
  HISTORY: 'safecheckin_history',
  ACCOUNTS: 'safecheckin_accounts',
  SELECTED_ACCOUNT_ID: 'safecheckin_selected_account_id',
} as const

export interface StoredAccount {
  id: string
  openId: string
  nickname: string
  createdAt: string
  updatedAt: string
  lastCheckedAt?: string
  lastStatusName?: string
  lastTaskName?: string
}

export interface StoredSettings {
  minDelayMs: number
  maxDelayMs: number
  gpsOffsetMax: number
}

const DEFAULT_SETTINGS: StoredSettings = {
  minDelayMs: 1000,
  maxDelayMs: 3000,
  gpsOffsetMax: 0.001,
}

// ---- legacy single-account (kept for migration only) ----

function getLegacyOpenId(): string | null {
  return localStorage.getItem(STORAGE_KEYS.OPEN_ID)
}

function getLegacyNickname(): string {
  return localStorage.getItem(STORAGE_KEYS.NICKNAME) ?? ''
}

function clearLegacyData(): void {
  localStorage.removeItem(STORAGE_KEYS.OPEN_ID)
  localStorage.removeItem(STORAGE_KEYS.NICKNAME)
}

// ---- multi-account storage ----

export function getAccounts(): StoredAccount[] {
  const raw = localStorage.getItem(STORAGE_KEYS.ACCOUNTS)
  if (!raw) return []
  try {
    return JSON.parse(raw)
  } catch {
    return []
  }
}

function saveAccounts(accounts: StoredAccount[]): void {
  localStorage.setItem(STORAGE_KEYS.ACCOUNTS, JSON.stringify(accounts))
}

export function getSelectedAccountId(): string | null {
  return localStorage.getItem(STORAGE_KEYS.SELECTED_ACCOUNT_ID)
}

function saveSelectedAccountId(id: string | null): void {
  if (id) {
    localStorage.setItem(STORAGE_KEYS.SELECTED_ACCOUNT_ID, id)
  } else {
    localStorage.removeItem(STORAGE_KEYS.SELECTED_ACCOUNT_ID)
  }
}

export function getSelectedAccount(): StoredAccount | null {
  const id = getSelectedAccountId()
  if (!id) return null
  const accounts = getAccounts()
  return accounts.find((a) => a.id === id) ?? null
}

export function addAccount(openId: string, nickname: string): StoredAccount {
  const accounts = getAccounts()
  const existing = accounts.find((a) => a.openId === openId)
  if (existing) return existing
  const now = new Date().toISOString()
  const account: StoredAccount = {
    id: generateAccountId(),
    openId,
    nickname,
    createdAt: now,
    updatedAt: now,
  }
  accounts.push(account)
  saveAccounts(accounts)
  if (!getSelectedAccountId()) {
    saveSelectedAccountId(account.id)
  }
  return account
}

export function updateAccountNickname(id: string, nickname: string): void {
  const accounts = getAccounts()
  const idx = accounts.findIndex((a) => a.id === id)
  if (idx === -1) return
  accounts[idx].nickname = nickname
  accounts[idx].updatedAt = new Date().toISOString()
  saveAccounts(accounts)
}

export function updateAccountStatus(
  id: string,
  statusName: string,
  taskName: string,
): void {
  const accounts = getAccounts()
  const idx = accounts.findIndex((a) => a.id === id)
  if (idx === -1) return
  accounts[idx].lastCheckedAt = new Date().toISOString()
  accounts[idx].lastStatusName = statusName
  accounts[idx].lastTaskName = taskName
  accounts[idx].updatedAt = new Date().toISOString()
  saveAccounts(accounts)
}

export function deleteAccount(id: string): void {
  let accounts = getAccounts()
  accounts = accounts.filter((a) => a.id !== id)
  saveAccounts(accounts)
  if (getSelectedAccountId() === id) {
    const next = accounts[0] ?? null
    saveSelectedAccountId(next?.id ?? null)
  }
}

export function selectAccount(id: string): void {
  const accounts = getAccounts()
  if (accounts.some((a) => a.id === id)) {
    saveSelectedAccountId(id)
  }
}

export function accountExists(openId: string): boolean {
  return getAccounts().some((a) => a.openId === openId)
}

export function getAccountCount(): number {
  return getAccounts().length
}

export const MAX_ACCOUNTS = 50

// ---- migration ----

export function runMigration(): boolean {
  const legacy = getLegacyOpenId()
  if (!legacy) return false
  const nickname = getLegacyNickname()
  addAccount(legacy, nickname)
  clearLegacyData()
  return true
}

// ---- settings ----

export function getSettings(): StoredSettings {
  const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS)
  if (!raw) return { ...DEFAULT_SETTINGS }
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(settings: StoredSettings): void {
  localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings))
}

// ---- history ----

export function getHistory(): CheckInHistoryEntry[] {
  const raw = localStorage.getItem(STORAGE_KEYS.HISTORY)
  if (!raw) return []
  try {
    return JSON.parse(raw)
  } catch {
    return []
  }
}

export function addHistory(entry: CheckInHistoryEntry): void {
  const list = getHistory()
  list.unshift(entry)
  if (list.length > 200) list.length = 200
  localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(list))
}

export function clearHistory(): void {
  localStorage.setItem(STORAGE_KEYS.HISTORY, '[]')
}

// ---- helpers ----

function generateAccountId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}
