import { Activity, ChevronRight, CircleCheckBig, LoaderCircle, ScanLine, UserRound } from 'lucide-react'
import { maskOpenId, maskUserName } from '../core/privacy'
import type { StoredAccount } from '../storage/localStore'
import StatusPanel from './StatusPanel'
import type { FlowStatus } from './StatusPanel'
import type { CheckInfo, SignWindowKind } from './appTypes'

interface Props {
  selectedAccount: StoredAccount | null
  checkInfo: CheckInfo | null
  signWindow: SignWindowKind
  alreadySigned: boolean
  canSignIn: boolean
  isRunning: boolean
  isCancelling: boolean
  flowStatus: FlowStatus
  statusMessage: string
  logs: string[]
  onStatusCheck: () => void
  onCheckIn: () => void
  onCancel: () => void
  onManageAccounts: () => void
}

function getWindowLabel(signWindow: SignWindowKind): string {
  if (signWindow === 'normal') return '正常签到时段'
  if (signWindow === 'late') return '补签时段'
  return '当前不可签到'
}

export default function CheckinWorkspace({
  selectedAccount,
  checkInfo,
  signWindow,
  alreadySigned,
  canSignIn,
  isRunning,
  isCancelling,
  flowStatus,
  statusMessage,
  logs,
  onStatusCheck,
  onCheckIn,
  onCancel,
  onManageAccounts,
}: Props) {
  const accountLabel = selectedAccount
    ? selectedAccount.nickname
      ? maskUserName(selectedAccount.nickname)
      : maskOpenId(selectedAccount.openId)
    : '尚未选择账号'
  const activeInfo = checkInfo?.accountId === selectedAccount?.id ? checkInfo : null
  const isLeave = Boolean(activeInfo?.isLeave)

  return (
    <div className="screen-stack checkin">
      <header className="screen-header screen-header--simple">
        <div>
          <h1 className="wordmark">平安打卡</h1>
          <h2 className="screen-title">签到</h2>
        </div>
        <span className="header-state"><UserRound size={16} aria-hidden="true" />{isRunning ? '处理中' : '单账号'}</span>
      </header>

      <section className="surface-card account-summary-card">
        <span className="tile-icon"><UserRound size={20} aria-hidden="true" /></span>
        <div>
          <p className="section-kicker">当前账号</p>
          <h2>{accountLabel}</h2>
          {selectedAccount?.nickname && <p>{maskOpenId(selectedAccount.openId)}</p>}
        </div>
        <button type="button" className="text-button" onClick={onManageAccounts}>
          管理账号<ChevronRight size={16} aria-hidden="true" />
        </button>
      </section>

      <section className="checkin-focus-card">
        <div className="checkin-icon" aria-hidden="true">
          {isRunning ? <LoaderCircle size={32} className="spin" />
            : alreadySigned || isLeave || canSignIn ? <CircleCheckBig size={32} /> : <ScanLine size={32} />}
        </div>
        <h2 key={`${isRunning}-${canSignIn}-${alreadySigned}-${isLeave}`}>
          {!selectedAccount
            ? '还没有可用账号'
            : isRunning
              ? '正在处理请求'
              : alreadySigned
                ? '本次已签到'
                : isLeave
                  ? '已请假，无需签到'
                  : canSignIn
                    ? signWindow === 'late'
                      ? '可以立即补签'
                      : '可以立即签到'
                    : '先完成状态检查'}
        </h2>
        <p>
          {!selectedAccount
            ? '请先添加账号，再检查签到状态。'
            : isRunning
              ? statusMessage || '流程仍在执行，可随时取消后续步骤。'
              : activeInfo
                ? `${getWindowLabel(signWindow)}，${activeInfo.signStatusName}`
                : '查看任务与签到状态，不会提交签到。'}
        </p>

        {isRunning ? (
          <button
            type="button"
            className="primary-button primary-button--danger"
            onClick={onCancel}
            disabled={isCancelling}
          >
            {isCancelling ? '取消中…' : '取消当前操作'}
          </button>
        ) : (
          <div className="action-stack">
            <button
              type="button"
              className={canSignIn ? 'secondary-button' : 'primary-button'}
              onClick={onStatusCheck}
              disabled={!selectedAccount}
            >
              检查状态
            </button>
            <button
              type="button"
              className={canSignIn ? 'primary-button' : 'secondary-button'}
              onClick={onCheckIn}
              disabled={!canSignIn}
            >
              {signWindow === 'late' ? '立即补签' : '立即签到'}
            </button>
          </div>
        )}
      </section>

      {activeInfo && (
        <section className="surface-card task-detail-card">
          <div className="section-heading section-heading--compact">
            <div>
              <p className="section-kicker">任务详情</p>
              <h2>{activeInfo.taskName}</h2>
            </div>
            <span className="status-pill">{activeInfo.signStatusName}</span>
          </div>
          <dl className="detail-grid">
            <div>
              <dt>平台</dt>
              <dd>{activeInfo.platform}</dd>
            </div>
            <div>
              <dt>日期</dt>
              <dd>{activeInfo.signDate || '未提供'}</dd>
            </div>
            <div>
              <dt>常规签到</dt>
              <dd>{activeInfo.signStartTime} - {activeInfo.signEndTime}</dd>
            </div>
            <div>
              <dt>补签截止</dt>
              <dd>23:30:00</dd>
            </div>
          </dl>
        </section>
      )}

      <section className="surface-card operation-status-card">
        <h2 className="icon-heading"><Activity size={20} aria-hidden="true" />执行状态</h2>
        <StatusPanel status={flowStatus} message={statusMessage} logs={logs} />
      </section>
    </div>
  )
}
