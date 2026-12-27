import { FileUp, Plus, Users } from 'lucide-react'
import { useRef, useState } from 'react'
import { maskOpenId, maskUserName } from '../core/privacy'
import type { StoredAccount } from '../storage/localStore'
import {
  MAX_ACCOUNTS,
  accountExists,
  addAccount,
  deleteAccount,
  getAccountCount,
  getAccounts,
  selectAccount,
  updateAccountNickname,
} from '../storage/localStore'

interface Props {
  selectedAccount: StoredAccount | null
  onAccountsChanged: () => void
  disabled?: boolean
}

export default function AccountManager({
  selectedAccount,
  onAccountsChanged,
  disabled = false,
}: Props) {
  const [showAdd, setShowAdd] = useState(false)
  const [showImport, setShowImport] = useState(false)
  const [inputOpenId, setInputOpenId] = useState('')
  const [inputNickname, setInputNickname] = useState('')
  const [showOpenId, setShowOpenId] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editNickname, setEditNickname] = useState('')
  const [importText, setImportText] = useState('')
  const [importResult, setImportResult] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const accounts = getAccounts()

  const refresh = () => onAccountsChanged()

  const handleAdd = () => {
    const openId = inputOpenId.trim()
    if (!openId) return
    if (accountExists(openId)) {
      setImportResult('此 OpenId 已存在，请勿重复添加。')
      return
    }
    if (getAccountCount() >= MAX_ACCOUNTS) {
      setImportResult(`最多保存 ${MAX_ACCOUNTS} 个账号，请先删除不用的账号。`)
      return
    }
    addAccount(openId, inputNickname.trim())
    setInputOpenId('')
    setInputNickname('')
    setShowAdd(false)
    setImportResult(null)
    refresh()
  }

  const handleDelete = (id: string) => {
    if (!window.confirm('确定要删除这个账号吗？此操作不可恢复。')) return
    setShowOpenId(false)
    deleteAccount(id)
    setImportResult(null)
    refresh()
  }

  const handleSaveNickname = (id: string) => {
    updateAccountNickname(id, editNickname.trim())
    setEditingId(null)
    setEditNickname('')
    refresh()
  }

  const handleImportText = () => {
    const lines = importText
      .split(/[\r\n]+/)
      .map((line) => line.trim())
      .filter(Boolean)
    if (lines.length === 0) return

    let added = 0
    let skipped = 0
    let invalid = 0
    const current = getAccounts()
    const seenOpenIds = new Set(current.map((account) => account.openId))

    for (const line of lines) {
      const commaIndex = line.indexOf(',')
      const spaceIndex = line.search(/\s/)
      let openId = line
      let nickname = ''

      if (commaIndex > 0) {
        openId = line.slice(0, commaIndex).trim()
        nickname = line.slice(commaIndex + 1).trim()
      } else if (spaceIndex > 0) {
        openId = line.slice(0, spaceIndex).trim()
        nickname = line.slice(spaceIndex + 1).trim()
      }

      if (!openId || openId.length < 10) {
        invalid += 1
        continue
      }
      if (seenOpenIds.has(openId) || current.length + added >= MAX_ACCOUNTS) {
        skipped += 1
        continue
      }
      seenOpenIds.add(openId)
      addAccount(openId, nickname)
      added += 1
    }

    setImportResult(`新增 ${added} 个，跳过重复 ${skipped} 个，无效 ${invalid} 个。`)
    setImportText('')
    setShowImport(false)
    refresh()
  }

  const handleFileUpload = () => {
    const file = fileRef.current?.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      setImportText(reader.result as string)
      if (fileRef.current) fileRef.current.value = ''
    }
    reader.readAsText(file, 'UTF-8')
  }

  return (
    <div className="account-manager">
      <div className="section-heading">
        <h2 className="icon-heading"><Users size={19} aria-hidden="true" />账号管理</h2>
        <span className="count-badge">{accounts.length} 个本地账号</span>
      </div>
      <section className="account-current-card" key={selectedAccount?.id}>
        <div>
          {selectedAccount && <p className="section-kicker">当前选择</p>}
          <h3>
            {selectedAccount
              ? selectedAccount.nickname
                ? maskUserName(selectedAccount.nickname)
                : maskOpenId(selectedAccount.openId)
              : '尚未添加账号'}
          </h3>
          {selectedAccount ? (
            <>
              <p className="account-open-id">
                {showOpenId ? selectedAccount.openId : maskOpenId(selectedAccount.openId)}
              </p>
              {selectedAccount.lastStatusName && (
                <p className="account-last-status">
                  最近状态：{selectedAccount.lastStatusName}
                  {selectedAccount.lastTaskName ? ` · ${selectedAccount.lastTaskName}` : ''}
                </p>
              )}
            </>
          ) : (
            <p className="account-open-id">添加或导入 OpenId 后即可使用。</p>
          )}
        </div>
        {selectedAccount && (
          <div className="account-current-actions">
            <button
              type="button"
              className="text-button"
              onClick={() => setShowOpenId((value) => !value)}
            >
              {showOpenId ? '隐藏 OpenId' : '显示 OpenId'}
            </button>
            <button
              type="button"
              className="text-button text-button--danger"
              onClick={() => handleDelete(selectedAccount.id)}
              disabled={disabled}
            >
              删除
            </button>
          </div>
        )}
      </section>

      <div className="manager-toolbar-actions">
        <button
          type="button"
          className="primary-button"
          aria-expanded={showAdd}
          onClick={() => {
            setShowAdd((value) => !value)
            setShowImport(false)
            setImportResult(null)
          }}
          disabled={disabled}
        >
          <Plus size={17} aria-hidden="true" />添加账号
        </button>
        <button
          type="button"
          className="secondary-button"
          aria-expanded={showImport}
          onClick={() => {
            setShowImport((value) => !value)
            setShowAdd(false)
            setImportResult(null)
          }}
          disabled={disabled}
        >
          <FileUp size={17} aria-hidden="true" />批量导入
        </button>
      </div>

      {importResult && <p className="inline-notice" role="status">{importResult}</p>}

      {showAdd && (
        <section className="form-panel" aria-label="添加账号">
          <label>
            <span>OpenId</span>
            <input
              type="text"
              value={inputOpenId}
              onChange={(event) => setInputOpenId(event.target.value)}
              placeholder="请输入 OpenId"
              disabled={disabled}
            />
          </label>
          <label>
            <span>昵称（选填）</span>
            <input
              type="text"
              value={inputNickname}
              onChange={(event) => setInputNickname(event.target.value)}
              placeholder="例如：我的账号"
              disabled={disabled}
            />
          </label>
          <button
            type="button"
            className="primary-button"
            onClick={handleAdd}
            disabled={disabled || !inputOpenId.trim()}
          >
            保存账号
          </button>
        </section>
      )}

      {showImport && (
        <section className="form-panel" aria-label="批量导入账号">
          <p className="form-hint">每行一个 OpenId，支持“OpenId,昵称”或“OpenId 昵称”。</p>
          <label>
            <span>导入文本</span>
            <textarea
              value={importText}
              onChange={(event) => setImportText(event.target.value)}
              placeholder="粘贴 OpenId 列表，每行一个"
              rows={6}
              disabled={disabled}
            />
          </label>
          <div className="form-action-row">
            <button
              type="button"
              className="primary-button primary-button--compact"
              onClick={handleImportText}
              disabled={disabled || !importText.trim()}
            >
              导入文本
            </button>
            <label className="file-button">
              选择 .txt / .csv
              <input
                ref={fileRef}
                type="file"
                accept=".txt,.csv"
                onChange={handleFileUpload}
                disabled={disabled}
              />
            </label>
          </div>
        </section>
      )}

      {accounts.length > 0 && (
        <div className="managed-account-list">
          {accounts.map((account) => {
            const isSelected = selectedAccount?.id === account.id
            const editing = editingId === account.id
            return (
              <article
                className={`managed-account-row ${isSelected ? 'managed-account-row--selected' : ''}`}
                key={account.id}
              >
                <div className="managed-account-copy">
                  {editing ? (
                    <div className="nickname-editor">
                      <input
                        type="text"
                        aria-label="编辑昵称"
                        value={editNickname}
                        onChange={(event) => setEditNickname(event.target.value)}
                        autoFocus
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') handleSaveNickname(account.id)
                          if (event.key === 'Escape') setEditingId(null)
                        }}
                      />
                      <button type="button" className="text-button" onClick={() => handleSaveNickname(account.id)}>
                        保存
                      </button>
                      <button type="button" className="text-button text-button--muted" onClick={() => setEditingId(null)}>
                        取消
                      </button>
                    </div>
                  ) : (
                    <>
                      <strong>{account.nickname ? maskUserName(account.nickname) : maskOpenId(account.openId)}</strong>
                      {account.nickname && <span>{maskOpenId(account.openId)}</span>}
                      {account.lastStatusName && <small>{account.lastStatusName}</small>}
                    </>
                  )}
                </div>
                {!editing && (
                  <div className="managed-account-actions">
                    {!isSelected && (
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => {
                          setShowOpenId(false)
                          selectAccount(account.id)
                          refresh()
                        }}
                        disabled={disabled}
                      >
                        选择
                      </button>
                    )}
                    {isSelected && <span className="current-label">当前</span>}
                    <button
                      type="button"
                      className="text-button text-button--muted"
                      onClick={() => {
                        setEditingId(account.id)
                        setEditNickname(account.nickname)
                      }}
                      disabled={disabled}
                    >
                      编辑
                    </button>
                    <button
                      type="button"
                      className="text-button text-button--danger"
                      onClick={() => handleDelete(account.id)}
                      disabled={disabled}
                    >
                      删除
                    </button>
                  </div>
                )}
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
