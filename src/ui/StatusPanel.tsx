export type FlowStatus =
  | 'idle'
  | 'checking_window'
  | 'logging_in'
  | 'fetching_tasks'
  | 'checking_status'
  | 'submitting'
  | 'done'
  | 'error'
  | 'cancelled'

interface Props {
  status: FlowStatus
  message: string
  logs: string[]
}

const statusLabels: Record<FlowStatus, string> = {
  idle: '就绪',
  checking_window: '检查时间窗口',
  logging_in: '登录中',
  fetching_tasks: '获取任务',
  checking_status: '检查签到状态',
  submitting: '提交签到',
  done: '完成',
  error: '错误',
  cancelled: '已取消',
}

const statusTones: Record<FlowStatus, string> = {
  idle: 'status-tone--idle',
  checking_window: 'status-tone--processing',
  logging_in: 'status-tone--processing',
  fetching_tasks: 'status-tone--processing',
  checking_status: 'status-tone--processing',
  submitting: 'status-tone--warning',
  done: 'status-tone--success',
  error: 'status-tone--danger',
  cancelled: 'status-tone--warning',
}

export default function StatusPanel({ status, message, logs }: Props) {
  return (
    <div className="status-panel">
      <div className="status-summary" role="status">
        <span className={`status-indicator ${statusTones[status]}`} aria-hidden="true" />
        <div key={status}>
          <strong>{statusLabels[status]}</strong>
          {status !== 'idle' && message && <p>{message}</p>}
          {status === 'idle' && <p>检查或签到后，可在这里查看过程与结果。</p>}
        </div>
      </div>

      {logs.length > 0 && (
        <details className="operation-log">
          <summary>查看执行日志（{logs.length}）</summary>
          <div>
            {logs.map((log, index) => (
              <p key={`${log}-${index}`}>{log}</p>
            ))}
          </div>
        </details>
      )}
    </div>
  )
}
