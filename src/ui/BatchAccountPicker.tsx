import { ArrowRight, Layers } from 'lucide-react'
import { maskOpenId, maskUserName } from '../core/privacy'
import type { StoredAccount } from '../storage/localStore'

interface Props {
  accounts: StoredAccount[]
  selectedIds: Set<string>
  disabled: boolean
  onManageAccounts: () => void
  onChange: (ids: Set<string>) => void
}

function accountLabel(account: StoredAccount): string {
  return account.nickname
    ? maskUserName(account.nickname)
    : maskOpenId(account.openId)
}

export default function BatchAccountPicker({
  accounts,
  selectedIds,
  disabled,
  onChange,
  onManageAccounts,
}: Props) {
  const allSelected = accounts.length > 0 && selectedIds.size === accounts.length

  const toggle = (id: string) => {
    const next = new Set(selectedIds)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    onChange(next)
  }

  const selectAll = () => onChange(new Set(accounts.map((account) => account.id)))
  const clear = () => onChange(new Set())

  return (
    <section className="surface-card batch-picker" aria-labelledby="batch-account-title">
      <div className="section-heading section-heading--compact">
        <h2 id="batch-account-title">选择账号</h2>
        <span className="count-badge">{selectedIds.size} 已选</span>
      </div>

      {accounts.length === 0 ? (
        <div className="empty-state empty-state--compact">
          <span className="tile-icon"><Layers size={28} aria-hidden="true" /></span>
          <p>还没有账号</p>
          <span>请先在“我的”中添加或导入账号。</span>
          <button type="button" onClick={onManageAccounts} className="primary-button">
            管理账号<ArrowRight size={17} aria-hidden="true" />
          </button>
        </div>
      ) : (
        <>
          <div className="selection-toolbar">
            <button
              type="button"
              className="text-button"
              onClick={allSelected ? clear : selectAll}
              disabled={disabled}
            >
              {allSelected ? '取消全选' : '全选账号'}
            </button>
            {selectedIds.size > 0 && !allSelected && (
              <button
                type="button"
                className="text-button text-button--muted"
                onClick={clear}
                disabled={disabled}
              >
                清空选择
              </button>
            )}
          </div>
          <div className="account-picker-list">
            {accounts.map((account) => {
              const checked = selectedIds.has(account.id)
              return (
                <label
                  className={`account-picker-row ${checked ? 'account-picker-row--selected' : ''}`}
                  key={account.id}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={disabled}
                    onChange={() => toggle(account.id)}
                  />
                  <span className="account-picker-copy">
                    <strong>{accountLabel(account)}</strong>
                    {account.nickname && <small>{maskOpenId(account.openId)}</small>}
                  </span>
                  {account.lastStatusName && (
                    <span className="row-status">{account.lastStatusName}</span>
                  )}
                </label>
              )
            })}
          </div>
        </>
      )}
    </section>
  )
}
