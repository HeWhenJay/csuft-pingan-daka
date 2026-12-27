import { describe, expect, it } from 'vitest'
import {
  addAccount,
  addHistory,
  accountExists,
  clearHistory,
  deleteAccount,
  getAccountCount,
  getAccounts,
  getHistory,
  getSelectedAccount,
  getSelectedAccountId,
  getSettings,
  runMigration,
  saveSettings,
  selectAccount,
  updateAccountNickname,
  updateAccountStatus,
} from './localStore'

describe('localStore account behavior', () => {
  it('selects the first account and moves selection after deletion', () => {
    const first = addAccount('openid-first', '甲')
    const second = addAccount('openid-second', '乙')

    expect(getSelectedAccount()?.id).toBe(first.id)
    selectAccount(second.id)
    deleteAccount(second.id)
    expect(getSelectedAccount()?.id).toBe(first.id)
  })

  it('migrates a legacy account only once', () => {
    localStorage.setItem('safecheckin_openid', 'legacy-openid')
    localStorage.setItem('safecheckin_nickname', '旧账号')

    expect(runMigration()).toBe(true)
    expect(getAccounts()).toHaveLength(1)
    expect(runMigration()).toBe(false)
    expect(getAccounts()).toHaveLength(1)
  })

  it('returns an existing account for a duplicate OpenId without adding a second account', () => {
    const first = addAccount('openid-duplicate', 'first')
    const duplicate = addAccount('openid-duplicate', 'second')

    expect(duplicate.id).toBe(first.id)
    expect(duplicate.nickname).toBe('first')
    expect(getAccountCount()).toBe(1)
    expect(accountExists('openid-duplicate')).toBe(true)
    expect(accountExists('openid-missing')).toBe(false)
  })

  it('updates a matching account nickname and status but ignores missing account ids', () => {
    const account = addAccount('openid-update', 'before')

    updateAccountNickname(account.id, 'after')
    updateAccountStatus(account.id, 'ready', 'task-a')
    updateAccountNickname('missing-id', 'ignored')
    updateAccountStatus('missing-id', 'ignored', 'ignored')

    expect(getAccounts()).toEqual([
      expect.objectContaining({
        id: account.id,
        nickname: 'after',
        lastStatusName: 'ready',
        lastTaskName: 'task-a',
        lastCheckedAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    ])
  })

  it('keeps an invalid selection untouched and clears selection when the last account is deleted', () => {
    expect(getSelectedAccountId()).toBeNull()
    expect(getSelectedAccount()).toBeNull()

    localStorage.setItem('safecheckin_selected_account_id', 'missing-id')
    expect(getSelectedAccount()).toBeNull()
    selectAccount('another-missing-id')
    expect(getSelectedAccountId()).toBe('missing-id')

    localStorage.removeItem('safecheckin_selected_account_id')
    const account = addAccount('openid-only', 'only')
    deleteAccount('missing-id')
    expect(getSelectedAccount()?.id).toBe(account.id)

    deleteAccount(account.id)
    expect(getAccounts()).toEqual([])
    expect(getSelectedAccountId()).toBeNull()
    expect(getSelectedAccount()).toBeNull()
  })

  it('returns false when migration has no legacy data', () => {
    expect(runMigration()).toBe(false)
  })

  it('returns empty account data when persisted account JSON is malformed', () => {
    localStorage.setItem('safecheckin_accounts', '{invalid')

    expect(getAccounts()).toEqual([])
  })
})

describe('localStore history behavior', () => {
  it('keeps latest history first, caps history at 200, and clears to an empty list', () => {
    for (let index = 0; index < 201; index += 1) {
      addHistory({
        id: String(index),
        timestamp: new Date(2026, 0, 1, 0, 0, index).toISOString(),
        openId: 'masked-in-ui-only',
        taskName: '任务',
        status: 'success',
        message: '成功',
      })
    }

    expect(getHistory()).toHaveLength(200)
    expect(getHistory()[0]?.id).toBe('200')
    clearHistory()
    expect(getHistory()).toEqual([])
  })

  it('returns an empty history when persisted history JSON is malformed', () => {
    localStorage.setItem('safecheckin_history', '{invalid')

    expect(getHistory()).toEqual([])
  })
})

describe('localStore settings behavior', () => {
  it('uses defaults for missing or malformed settings and merges persisted settings', () => {
    expect(getSettings()).toEqual({
      minDelayMs: 1000,
      maxDelayMs: 3000,
      gpsOffsetMax: 0.001,
    })

    localStorage.setItem('safecheckin_settings', '{invalid')
    expect(getSettings()).toEqual({
      minDelayMs: 1000,
      maxDelayMs: 3000,
      gpsOffsetMax: 0.001,
    })

    localStorage.setItem(
      'safecheckin_settings',
      JSON.stringify({ minDelayMs: 25 }),
    )
    expect(getSettings()).toEqual({
      minDelayMs: 25,
      maxDelayMs: 3000,
      gpsOffsetMax: 0.001,
    })
  })

  it('saves settings for later retrieval', () => {
    saveSettings({
      minDelayMs: 10,
      maxDelayMs: 20,
      gpsOffsetMax: 0.002,
    })

    expect(getSettings()).toEqual({
      minDelayMs: 10,
      maxDelayMs: 20,
      gpsOffsetMax: 0.002,
    })
  })
})
