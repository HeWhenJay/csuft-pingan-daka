import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { Play, Square, User, ArrowRight, UserRoundPlus, Terminal, UsersRound } from 'lucide-react'
import BeijingClock from './BeijingClock'
import StatusBadge from '../common/StatusBadge'
import ProgressLog from './ProgressLog'
import SchedulePanel from './SchedulePanel'
import type { SavedOpenId, CheckInResult } from '@shared/types'
import type { CheckInProgressEvent, CheckInStep } from '@shared/ipc-channels'

const api = window.electronAPI
const dateLabel = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai' })

interface Props {
  isRunning: boolean
  setIsRunning: (value: boolean) => void
}

export default function CheckInModule({ isRunning, setIsRunning }: Props) {
  const navigate = useNavigate()
  const [openIds, setOpenIds] = useState<SavedOpenId[]>([])
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [currentStep, setCurrentStep] = useState<CheckInStep>('idle')
  const [statusMessage, setStatusMessage] = useState('')
  const [results, setResults] = useState<CheckInResult[]>([])
  const [todayCount, setTodayCount] = useState(0)
  const [accountStates, setAccountStates] = useState<Map<string, { status: string; message: string }>>(new Map())
  const cancelRequestedRef = useRef(false)

  useEffect(() => {
    void loadOpenIds()
  }, [])

  // Read the same local history after a run, on return, and at Beijing midnight.
  // Refreshing the counter must never reset the user's selection.
  useEffect(() => {
    let active = true
    let timeout: number
    const refresh = async () => {
      window.clearTimeout(timeout)
      const dayMs = 86_400_000
      const untilMidnight = dayMs - (Date.now() + 8 * 3_600_000) % dayMs
      timeout = window.setTimeout(refresh, untilMidnight + 50)
      const history = await api?.history.list().catch(() => undefined)
      if (active && history) {
        const today = dateLabel.format(new Date())
        setTodayCount(history.filter(entry => {
          const date = new Date(entry.timestamp)
          return Number.isFinite(date.getTime()) && dateLabel.format(date) === today
        }).length)
      }
    }
    void refresh()
    window.addEventListener('focus', refresh)
    return () => {
      active = false
      window.clearTimeout(timeout)
      window.removeEventListener('focus', refresh)
    }
  }, [results])

  const loadOpenIds = async () => {
    const list = await api?.openId.list()
    const validList = (list ?? []).filter((o) => o.isValid)
    setOpenIds(validList)
    if (validList.length > 0) {
      setSelectedIds(new Set([validList[0].openId]))
    }
  }

  const toggleSelect = (openId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(openId)) next.delete(openId)
      else next.add(openId)
      return next
    })
  }

  const selectAll = () => {
    if (selectedIds.size === openIds.length) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(openIds.map((o) => o.openId)))
    }
  }

  const handleProgress = useCallback((event: CheckInProgressEvent) => {
    switch (event.type) {
      case 'start':
        if (event.openId) {
          setAccountStates((prev) => {
            const next = new Map(prev)
            next.set(event.openId, { status: 'running', message: '开始处理...' })
            return next
          })
        }
        break
      case 'signInResult':
        if (event.openId) {
          setAccountStates((prev) => {
            const next = new Map(prev)
            next.set(event.openId, { status: 'running', message: '已登录' })
            return next
          })
        }
        break
      case 'signRecordResponse':
        if (event.openId) {
          setAccountStates((prev) => {
            const next = new Map(prev)
            const isLate = event.message.includes('补打卡')
            const isSuccess = event.message.includes('成功')
            next.set(event.openId, {
              status: isSuccess ? (isLate ? 'late_success' : 'success') : 'failed',
              message: event.message,
            })
            return next
          })
        }
        break
      case 'finish':
        if (event.openId) {
          setAccountStates((prev) => {
            const next = new Map(prev)
            const current = next.get(event.openId)
            if (!current || current.status === 'running') {
              next.set(event.openId, { status: 'failed', message: '未完成' })
            }
            return next
          })
        }
        break
      case 'cancelled':
        if (event.openId) {
          setAccountStates((prev) => {
            const next = new Map(prev)
            next.set(event.openId, { status: 'cancelled', message: '已取消' })
            return next
          })
        }
        break
      case 'signTimeInvalid':
        if (event.openId) {
          setAccountStates((prev) => {
            const next = new Map(prev)
            next.set(event.openId, { status: 'time_invalid', message: '未到打卡时间' })
            return next
          })
        }
        break
      case 'noTask':
        if (event.openId) {
          setAccountStates((prev) => {
            const next = new Map(prev)
            next.set(event.openId, { status: 'failed', message: event.message })
            return next
          })
        }
        break
      case 'alreadySigned':
        if (event.openId) {
          setAccountStates((prev) => {
            const next = new Map(prev)
            next.set(event.openId, { status: 'success', message: event.message })
            return next
          })
        }
        break
      case 'leave':
        if (event.openId) {
          setAccountStates((prev) => {
            const next = new Map(prev)
            next.set(event.openId, { status: 'leave', message: event.message })
            return next
          })
        }
        break
      case 'error':
        if (event.openId) {
          setAccountStates((prev) => {
            const next = new Map(prev)
            next.set(event.openId, { status: 'failed', message: event.message })
            return next
          })
        }
        break
    }
  }, [])

  useEffect(() => {
    const unsub = api?.checkIn.onProgress(handleProgress)
    return () => { unsub?.() }
  }, [handleProgress])

  const handleCheckIn = async () => {
    if (selectedIds.size === 0) return
    cancelRequestedRef.current = false
    setIsRunning(true)
    setCurrentStep('authenticating')
    setStatusMessage('正在登录...')
    setResults([])
    setAccountStates(new Map())

    try {
      const result = await api?.checkIn.execute(Array.from(selectedIds))
      if (result?.results) {
        setResults(result.results)

        // Cancelled takes priority over any other status
        const allCancelled = result.results.every((r) => r.status === 'cancelled')
        const someCancelled = result.results.some((r) => r.status === 'cancelled')
        if (cancelRequestedRef.current || allCancelled || someCancelled) {
          setCurrentStep('cancelled')
          setStatusMessage('签到已取消')
          return
        }

        const allNormal = result.results.every((r) => r.status === 'success')
        const allLate = result.results.every((r) => r.status === 'late_success')
        const allLeave = result.results.every((r) => r.status === 'leave')
        const allOk = result.results.every(
          (r) => r.status === 'success' || r.status === 'late_success' || r.status === 'leave',
        )
        const anyFail = !allOk

        if (anyFail) {
          setCurrentStep('error')
          setStatusMessage('打卡失败')
        } else if (allNormal) {
          setCurrentStep('done')
          setStatusMessage('打卡完成')
        } else if (allLate) {
          setCurrentStep('done')
          setStatusMessage('补打卡完成')
        } else if (allLeave) {
          setCurrentStep('done')
          setStatusMessage('已请假（无需签到）')
        } else if (allOk) {
          setCurrentStep('done')
          setStatusMessage('全部账号处理完成')
        } else {
          setCurrentStep('done')
          setStatusMessage('全部账号处理完成')
        }
      } else if (!result?.success && result?.message) {
        setCurrentStep('error')
        setStatusMessage(result.message)
      }
    } catch (err) {
      setCurrentStep('error')
      setStatusMessage(String(err))
    } finally {
      setIsRunning(false)
    }
  }

  const handleCancel = async () => {
    cancelRequestedRef.current = true
    await api?.checkIn.cancel()
    setIsRunning(false)
    setCurrentStep('cancelled')
    setStatusMessage('签到已取消')
  }

  const getStepBadge = () => {
    switch (currentStep) {
      case 'idle': return <StatusBadge status="idle" label="就绪" />
      case 'authenticating':
      case 'fetching_tasks':
      case 'checking_status':
      case 'submitting':
      case 'verifying': return <StatusBadge status="loading" label={statusMessage || '执行中'} pulse />
      case 'done': {
        if (statusMessage === '补打卡完成' || statusMessage === '打卡/补打卡完成') {
          return <StatusBadge status="warning" label={statusMessage} />
        }
        return <StatusBadge status="success" label={statusMessage} />
      }
      case 'error': return <StatusBadge status="error" label={statusMessage || '失败'} />
      case 'cancelled': return <StatusBadge status="warning" label="已取消" />
      default: return null
    }
  }

  const normalCount = results.filter((r) => r.status === 'success').length
  const lateCount = results.filter((r) => r.status === 'late_success').length
  const leaveCount = results.filter((r) => r.status === 'leave').length
  const failCount = results.filter(
    (r) => r.status !== 'success' && r.status !== 'late_success' && r.status !== 'leave',
  ).length

  return (
    <div className="dashboard">
      <header className="page-title">
        <h1>签到</h1>
        <div className="inline-flex items-center gap-3">
          <span className="daily-count" title="按今日打卡记录数统计，包含未成功的尝试">今日打卡 <strong>{todayCount}</strong> 次</span>
          <div role="status">{getStepBadge()}</div>
        </div>
      </header>
      <BeijingClock />
      <div className="workbench">
        <section className="surface-panel manual-panel">
          <header className="panel-heading">
            <h2><UsersRound size={18} />手动签到</h2>
            <span className="account-count">有效账号 <strong>{openIds.length}</strong></span>
          </header>
          {openIds.length === 0 ? (
            <div className="account-blank">
              <span className="empty-glyph"><UserRoundPlus size={22} strokeWidth={1.7} /></span>
              <div>
                <p>暂无有效账号</p>
                <button onClick={() => navigate('/openid')} className="text-action">
                  去 OpenId 页面 <ArrowRight size={14} />
                </button>
              </div>
            </div>
          ) : (
            <div className="account-options">
              {openIds.map((item) => (
                <label
                  key={item.openId}
                  className={`check-account ${
                    selectedIds.has(item.openId)
                      ? 'is-selected'
                      : 'border-transparent'
                  } ${isRunning ? 'pointer-events-none opacity-50' : ''}`}
                >
                  <input
                    type="checkbox"
                    disabled={isRunning}
                    checked={selectedIds.has(item.openId)}
                    onChange={() => toggleSelect(item.openId)}
                    className="w-3.5 h-3.5 rounded border-white/15 bg-white/5 accent-[var(--brand)]"
                  />
                  <div className="w-8 h-8 rounded-full bg-white/[0.06] flex items-center justify-center border border-white/[0.06]">
                    <User size={15} className="text-[var(--text-secondary)]" />
                  </div>
                  <div className="min-w-0 flex-1 break-all">
                    <div className="text-sm text-white/75 font-medium">{item.nickname || item.userName}</div>
                    <div className="text-xs text-[var(--text-muted)]">{item.accountNo}</div>
                  </div>
                  {(() => {
                    const state = accountStates.get(item.openId)
                    if (state) {
                      const badgeStatus =
                        state.status === 'success' ? 'success'
                        : state.status === 'leave' ? 'info'
                        : state.status === 'late_success' ? 'warning'
                        : state.status === 'time_invalid' ? 'error'
                        : state.status === 'failed' ? 'error'
                        : state.status === 'cancelled' ? 'warning'
                        : 'loading'
                      return <StatusBadge status={badgeStatus} label={state.message} pulse={state.status === 'running'} />
                    }
                    const result = results.find((r) => r.openId === item.openId)
                    if (result) {
                      const badgeStatus =
                        result.status === 'success' ? 'success'
                        : result.status === 'leave' ? 'info'
                        : result.status === 'late_success' ? 'warning'
                        : result.status === 'time_invalid' ? 'error'
                        : 'error'
                      return <StatusBadge status={badgeStatus} label={result.message} />
                    }
                    return null
                  })()}
                </label>
              ))}
            </div>
          )}
          <div className="manual-footer">
            <div className="selection">
              已选 <b>{selectedIds.size}</b>
              {openIds.length > 0 && (
                <button onClick={selectAll} disabled={isRunning} className="text-action">
                  {selectedIds.size === openIds.length ? '取消全选' : '全选'}
                </button>
              )}
            </div>
            {!isRunning ? (
              <button onClick={handleCheckIn} disabled={selectedIds.size === 0} className="btn-liquid">
                <Play size={15} /> 立即打卡
              </button>
            ) : (
              <button onClick={handleCancel} className="btn-liquid-danger">
                <Square size={15} /> 取消打卡
              </button>
            )}
          </div>
        {/* Results */}
        {results.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-3">
            {normalCount > 0 && (
              <div className="glass-success px-3 py-1.5 rounded-lg text-xs font-medium text-green-400">
                {normalCount} 打卡完成
              </div>
            )}
            {lateCount > 0 && (
              <div className="glass-warning px-3 py-1.5 rounded-lg text-xs font-medium text-yellow-400">
                {lateCount} 补打卡完成
              </div>
            )}
            {leaveCount > 0 && (
              <div className="px-3 py-1.5 rounded-lg text-xs font-medium text-violet-300 bg-violet-300/10 border border-violet-300/20">
                {leaveCount} 已请假
              </div>
            )}
            {failCount > 0 && (
              <div className="glass-error px-3 py-1.5 rounded-lg text-xs font-medium text-red-400">
                {failCount} 失败
              </div>
            )}
          </div>
        )}

        </section>
        <SchedulePanel />
      </div>
      <section className="surface-panel log-panel">
        <header className="panel-heading">
          <h2><Terminal size={18} />实时日志</h2>
        </header>
        <ProgressLog isRunning={isRunning} />
      </section>
    </div>
  )
}
