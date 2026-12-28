import { CalendarDays } from 'lucide-react'
import { memo } from 'react'
import type { CheckInHistoryEntry } from '../api/types'
import { maskAccountNo, maskOpenId, maskUserName } from '../core/privacy'

interface Props {
  history: CheckInHistoryEntry[]
  onClear: () => void
  compact?: boolean
}

const statusLabels: Record<string, { label: string; tone: string }> = {
  success: { label: '签到成功', tone: 'history-status--success' },
  late_success: { label: '补签成功', tone: 'history-status--warning' },
  leave: { label: '已请假', tone: 'history-status--processing' },
  failed: { label: '失败', tone: 'history-status--danger' },
  cancelled: { label: '已取消', tone: 'history-status--muted' },
  time_invalid: { label: '时间无效', tone: 'history-status--warning' },
  already_signed: { label: '已签到', tone: 'history-status--processing' },
  no_task: { label: '无任务', tone: 'history-status--muted' },
}

function getIdentity(entry: CheckInHistoryEntry): string {
  return (
    maskUserName(entry.accountLabel || '') ||
    maskUserName(entry.userName || '') ||
    maskAccountNo(entry.accountNo || '') ||
    maskOpenId(entry.openId)
  )
}

function HistoryList({ history, onClear, compact = false }: Props) {
  const visibleHistory = compact ? history.slice(0, 3) : history

  if (visibleHistory.length === 0) {
    return (
      <div className="empty-state empty-state--compact">
        <span className="tile-icon"><CalendarDays size={25} aria-hidden="true" /></span>
        <p>暂无签到记录</p>
        <span>完成签到后，结果会保存在本机。</span>
      </div>
    )
  }

  return (
    <div className="history-list">
      {!compact && (
        <div className="history-toolbar">
          <span>共 {history.length} 条记录</span>
          <button type="button" className="text-button text-button--danger" onClick={onClear}>
            清空记录
          </button>
        </div>
      )}
      <div className={`history-rows ${compact ? 'history-rows--compact' : ''}`}>
        {visibleHistory.map((entry) => {
          const status = statusLabels[entry.status] ?? {
            label: entry.status,
            tone: 'history-status--muted',
          }
          return (
            <article className="history-row" key={entry.id}>
              <div className="history-row-copy">
                <strong>{entry.taskName || '签到'}</strong>
                <span>{getIdentity(entry)}</span>
                <small>
                  {entry.signTime ? `签到时间 ${entry.signTime}` : new Date(entry.timestamp).toLocaleString('zh-CN', {
                    timeZone: 'Asia/Shanghai',
                    month: '2-digit',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </small>
              </div>
              <span className={`history-status ${status.tone}`}>{status.label}</span>
            </article>
          )
        })}
      </div>
    </div>
  )
}

export default memo(HistoryList)
