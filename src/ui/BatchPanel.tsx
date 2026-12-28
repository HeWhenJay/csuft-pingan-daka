import { getTaskSignWindow } from '../core/checkinWindow'
import { maskOpenId, maskUserName } from '../core/privacy'
import type { StoredAccount } from '../storage/localStore'

export type BatchCheckStatus =
  | 'idle'
  | 'checking'
  | 'ready'
  | 'already_signed'
  | 'leave'
  | 'closed'
  | 'failed'

export type BatchSignStatus =
  | 'idle'
  | 'running'
  | 'success'
  | 'late_success'
  | 'skipped'
  | 'failed'
  | 'cancelled'

export interface BatchAccountResult {
  accountId: string
  checkStatus: BatchCheckStatus
  signStatus: BatchSignStatus
  taskName?: string
  signDate?: string
  signStartTime?: string
  signEndTime?: string
  signStatusName?: string
  signStatusCode?: number
  message?: string
}

interface Props {
  accounts: StoredAccount[]
  batchSelectedIds: Set<string>
  batchResults: Map<string, BatchAccountResult>
  isRunning: boolean
  isCancelling: boolean
  onBatchCheck: () => void
  onBatchSignIn: () => void
  onCancel: () => void
}

function accountLabel(account: StoredAccount): string {
  return account.nickname ? maskUserName(account.nickname) : maskOpenId(account.openId)
}

function checkStatusLabel(status: BatchCheckStatus): { text: string; tone: string } {
  switch (status) {
    case 'checking': return { text: '检查中', tone: 'batch-status--processing' }
    case 'ready': return { text: '可签到', tone: 'batch-status--success' }
    case 'already_signed': return { text: '已签到', tone: 'batch-status--muted' }
    case 'leave': return { text: '已请假', tone: 'batch-status--success' }
    case 'closed': return { text: '不可签到', tone: 'batch-status--danger' }
    case 'failed': return { text: '检查失败', tone: 'batch-status--danger' }
    default: return { text: '待检查', tone: 'batch-status--muted' }
  }
}

function signStatusLabel(status: BatchSignStatus): { text: string; tone: string } {
  switch (status) {
    case 'running': return { text: '签到中', tone: 'batch-status--processing' }
    case 'success': return { text: '成功', tone: 'batch-status--success' }
    case 'late_success': return { text: '补签成功', tone: 'batch-status--warning' }
    case 'skipped': return { text: '跳过', tone: 'batch-status--muted' }
    case 'failed': return { text: '失败', tone: 'batch-status--danger' }
    case 'cancelled': return { text: '已取消', tone: 'batch-status--muted' }
    default: return { text: '未开始', tone: 'batch-status--muted' }
  }
}

function isCurrentlyReady(result: BatchAccountResult): boolean {
  if (result.checkStatus !== 'ready') return false
  if (!result.signDate || !result.signStartTime || !result.signEndTime) return false
  return getTaskSignWindow(result.signDate, result.signStartTime, result.signEndTime) !== 'closed'
}

export default function BatchPanel({
  accounts,
  batchSelectedIds,
  batchResults,
  isRunning,
  isCancelling,
  onBatchCheck,
  onBatchSignIn,
  onCancel,
}: Props) {
  const selectedAccounts = accounts.filter((account) => batchSelectedIds.has(account.id))
  if (selectedAccounts.length === 0) return null

  let readyCount = 0
  let alreadySignedCount = 0
  let failedCheckCount = 0
  let successSignCount = 0
  let checkedCount = 0

  for (const account of selectedAccounts) {
    const result = batchResults.get(account.id)
    if (!result) continue
    checkedCount += 1
    if (isCurrentlyReady(result)) readyCount += 1
    if (result.checkStatus === 'already_signed') alreadySignedCount += 1
    if (result.checkStatus === 'failed') failedCheckCount += 1
    if (result.signStatus === 'success' || result.signStatus === 'late_success') successSignCount += 1
  }

  const hasChecked = checkedCount > 0
  const canBatchSignIn = hasChecked && readyCount > 0 && !isRunning

  return (
    <section className="surface-card batch-panel" aria-labelledby="batch-operation-title">
      <div className="section-heading section-heading--compact">
        <h2 id="batch-operation-title">批量操作</h2>
        <span className="count-badge">{selectedAccounts.length} 个账号</span>
      </div>

      <div className="batch-stat-grid" aria-live="polite">
        <span><strong key={readyCount}>{readyCount}</strong> 可签到</span>
        <span><strong key={alreadySignedCount}>{alreadySignedCount}</strong> 已签到</span>
        <span><strong key={failedCheckCount}>{failedCheckCount}</strong> 检查失败</span>
        <span><strong key={successSignCount}>{successSignCount}</strong> 已完成</span>
      </div>

      {isRunning ? (
        <button
          type="button"
          className="primary-button primary-button--danger"
          onClick={onCancel}
          disabled={isCancelling}
        >
          {isCancelling ? '取消中…' : '取消批量操作'}
        </button>
      ) : (
        <div className="action-stack">
          <button type="button" className={canBatchSignIn ? 'secondary-button' : 'primary-button'} onClick={onBatchCheck}>
            批量检查状态
          </button>
          <button
            type="button"
            className={canBatchSignIn ? 'primary-button' : 'secondary-button'}
            onClick={onBatchSignIn}
            disabled={!canBatchSignIn}
          >
            批量签到 / 补签
          </button>
        </div>
      )}

      {!hasChecked && !isRunning && <p className="operation-hint">状态检查不会提交签到，完成后才会开放批量签到。</p>}
      {hasChecked && readyCount === 0 && !isRunning && <p className="operation-hint">当前没有可签到账号，请查看下方结果。</p>}

      {batchResults.size > 0 && (
        <div className="batch-results">
          {selectedAccounts.map((account) => {
            const result = batchResults.get(account.id)
            const check = checkStatusLabel(result?.checkStatus ?? 'idle')
            const sign = signStatusLabel(result?.signStatus ?? 'idle')
            return (
              <article className="batch-result-row" key={account.id}>
                <div>
                  <strong>{accountLabel(account)}</strong>
                  <span>{result?.taskName || result?.message || '等待检查'}</span>
                </div>
                <div className="batch-result-statuses">
                  <span className={`batch-status ${check.tone}`}>{check.text}</span>
                  {result?.signStatus && result.signStatus !== 'idle' && (
                    <span className={`batch-status ${sign.tone}`}>{sign.text}</span>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
