import { useEffect, useMemo, useState } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { CheckCircle2, XCircle, Clock, Trash2, Calendar, Download, ChevronDown } from 'lucide-react'
import GlassPanel from '../layout/GlassPanel'
import StatusBadge from '../common/StatusBadge'
import { buildWeeklyCheckInDays } from '@shared/types'
import type { CheckInHistory, WeeklyCheckInDayState } from '@shared/types'

const api = window.electronAPI
const dateKey = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' })
const entryTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: 'numeric', day: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

type FilterType = 'all' | 'success' | 'failed' | 'partial'

const weekdayLabels = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']

const weeklyStateMeta: Record<WeeklyCheckInDayState, { label: string; className: string }> = {
  success: { label: '已签到', className: 'weekly-day-success' },
  missed: { label: '未签到', className: 'weekly-day-missed' },
  pending: { label: '待签到', className: 'weekly-day-pending' },
}

const isSuccessStatus = (result: { status: string }) =>
  result.status === 'success' || result.status === 'late_success' || result.status === 'leave'
const isFailStatus = (result: { status: string }) => !isSuccessStatus(result)

export default function HistoryModule() {
  const reduce = useReducedMotion()
  const [history, setHistory] = useState<CheckInHistory[]>([])
  const [loading, setLoading] = useState(true)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [showClearConfirm, setShowClearConfirm] = useState(false)
  const [filter, setFilter] = useState<FilterType>('all')
  const [referenceTime, setReferenceTime] = useState(() => new Date())

  useEffect(() => {
    void loadHistory()
  }, [])

  useEffect(() => {
    const refreshReferenceTime = () => setReferenceTime(new Date())
    const handleFocus = () => refreshReferenceTime()
    const millisecondsToNextMinute = 60_000 - (Date.now() % 60_000) + 30
    let intervalId: number | undefined
    const timeoutId = window.setTimeout(() => {
      refreshReferenceTime()
      intervalId = window.setInterval(refreshReferenceTime, 60_000)
    }, millisecondsToNextMinute)

    window.addEventListener('focus', handleFocus)
    return () => {
      window.clearTimeout(timeoutId)
      if (intervalId !== undefined) window.clearInterval(intervalId)
      window.removeEventListener('focus', handleFocus)
    }
  }, [])

  const loadHistory = async () => {
    const list = await api?.history.list()
    setHistory(list ?? [])
    setLoading(false)
    setReferenceTime(new Date())
  }

  const handleClear = async () => {
    await api?.history.clear()
    setHistory([])
    setShowClearConfirm(false)
    setReferenceTime(new Date())
  }

  const filteredHistory = useMemo(() => {
    switch (filter) {
      case 'success':
        return history.filter((entry) => entry.results.length > 0 && entry.results.every(isSuccessStatus))
      case 'failed':
        return history.filter((entry) => entry.results.length > 0 && entry.results.every(isFailStatus))
      case 'partial':
        return history.filter((entry) => entry.results.length > 0 && entry.results.some(isSuccessStatus) && entry.results.some(isFailStatus))
      default:
        return history
    }
  }, [history, filter])

  const weeklyDays = useMemo(
    () => buildWeeklyCheckInDays(history, referenceTime),
    [history, referenceTime],
  )

  const weekRange = useMemo(() => {
    if (weeklyDays.length === 0) return ''
    const start = weeklyDays[0]
    const end = weeklyDays[weeklyDays.length - 1]
    return start.month === end.month
      ? `${start.month}月${start.day}日-${end.day}日`
      : `${start.month}月${start.day}日-${end.month}月${end.day}日`
  }, [weeklyDays])

  const today = dateKey.format(referenceTime)
  const totalAccounts = history.reduce((sum, entry) => sum + entry.openIds.length, 0)
  const totalSuccess = history.reduce((sum, entry) => sum + entry.results.filter(isSuccessStatus).length, 0)
  const totalFail = history.reduce((sum, entry) => sum + entry.results.filter(isFailStatus).length, 0)

  const handleExport = () => {
    const data = JSON.stringify(history, null, 2)
    const blob = new Blob([data], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `csuft-checkin-history-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  const toggleExpand = (id: string) => {
    setExpanded((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  if (loading) {
    return (
      <GlassPanel title="签到历史" className="h-full">
        <div className="flex items-center justify-center py-8">
          <div className="h-5 w-5 animate-spin rounded-full border-2 border-white/[0.12] border-t-violet-300" />
        </div>
      </GlassPanel>
    )
  }

  return (
    <div className="page-stack">
      <header className="page-title">
        <h1>签到历史</h1>
        {history.length > 0 && (
          <div className="flex shrink-0 items-center gap-2">
            <button
              onClick={handleExport}
              className="btn-liquid-ghost"
            >
              <Download size={15} strokeWidth={1.8} /> 导出
            </button>
            {showClearConfirm ? (
              <>
                <button
                  onClick={handleClear}
                  className="rounded-md border border-red-400/30 bg-red-400/[0.12] px-2 py-1 text-xs text-red-200 transition-colors hover:bg-red-400/[0.2]"
                >
                  确认清空
                </button>
                <button
                  onClick={() => setShowClearConfirm(false)}
                  className="rounded-md px-2 py-1 text-xs text-[var(--text-muted)] transition-colors hover:bg-white/[0.06] hover:text-white/80"
                >
                  取消
                </button>
              </>
            ) : (
              <button
                onClick={() => setShowClearConfirm(true)}
                className="btn-liquid-ghost hover:text-red-300"
              >
                <Trash2 size={15} strokeWidth={1.8} /> 清空
              </button>
            )}
          </div>
        )}
      </header>
      <section className="surface-panel week-panel" aria-labelledby="weekly-checkin-heading">
          <header className="panel-heading">
            <h2 id="weekly-checkin-heading"><Calendar size={18} />本周打卡</h2>
            <span className="week-range">{weekRange} · 上海时区</span>
          </header>

          <div className="weekly-grid">
            {weeklyDays.map((day, index) => {
              const state = weeklyStateMeta[day.state]
              const weekday = weekdayLabels[day.weekday - 1]
              const activity = day.successCount > 0
                ? `，${day.successCount} 个成功结果`
                : day.attemptCount > 0
                  ? `，${day.attemptCount} 个未成功结果`
                  : ''

              return (
                <div
                  key={day.dateKey}
                  tabIndex={0}
                  role="group"
                  aria-current={day.dateKey === today ? 'date' : undefined}
                  style={{ animationDelay: `${index * 26}ms` }}
                  className={`weekly-day ${state.className}`}
                  aria-label={`${weekday}，${day.month}月${day.day}日，${state.label}${activity}`}
                  title={`${weekday} ${day.month}月${day.day}日 ${state.label}${activity}`}
                >
                  <span className="weekly-day__weekday">{day.dateKey === today ? '今天' : weekday}</span>
                  <span className="weekly-day__date">{day.day}</span>
                  <span className="weekly-day__state">{state.label}</span>
                </div>
              )
            })}
          </div>

          <div className="weekly-legend" aria-label="本周打卡状态图例">
            <span className="weekly-legend__item"><span className="weekly-legend__swatch weekly-legend__swatch--success" />已签到</span>
            <span className="weekly-legend__item"><span className="weekly-legend__swatch weekly-legend__swatch--missed" />过去未签到</span>
            <span className="weekly-legend__item"><span className="weekly-legend__swatch weekly-legend__swatch--pending" />待签到</span>
          </div>
      </section>
      <section className="surface-panel history-records">
        <header className="panel-heading">
          <h2>打卡明细</h2>
          <span className="week-range">共 {history.length} 条记录</span>
        </header>
        {history.length === 0 ? (
          <div className="history-empty">
            <Calendar size={26} strokeWidth={1.6} />
            <strong>暂无打卡历史</strong>
            <p>完成一次立即打卡或定时打卡后会显示在这里。</p>
          </div>
        ) : (
          <div className="panel-body space-y-4">
            <div className="history-stats">
              <span>记录数 <b>{history.length}</b></span>
              <span>总账号 <b>{totalAccounts}</b></span>
              <span>成功 <b className="text-emerald-300">{totalSuccess}</b></span>
              <span>失败 <b className="text-red-300">{totalFail}</b></span>
            </div>

            <div className="segmented-control flex-wrap">
              {([
                ['all', '全部'],
                ['success', '成功'],
                ['failed', '失败'],
                ['partial', '部分成功'],
              ] as [FilterType, string][]).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setFilter(key)}
                  aria-pressed={filter === key}
                  className={`segmented-control__item px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    filter === key
                      ? 'bg-[#2a263d] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                      : 'text-[var(--text-muted)] hover:bg-white/[0.05] hover:text-white/80'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {filteredHistory.length === 0 ? (
              <div className="rounded-[9px] border border-dashed border-white/[0.1] px-4 py-7 text-center text-sm text-[var(--text-muted)]">
                暂无符合当前筛选条件的记录。
              </div>
            ) : (
              <div className="space-y-2">
                <AnimatePresence initial={false}>
                  {filteredHistory.map((entry) => (
                    <motion.div
                      key={entry.id}
                      initial={false}
                      className="glass glass-hover overflow-hidden"
                    >
                      <button
                        onClick={() => toggleExpand(entry.id)}
                        aria-expanded={expanded.has(entry.id)}
                        className="flex w-full items-center justify-between gap-3 p-3 text-left"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <Clock size={14} strokeWidth={1.8} className="shrink-0 text-[var(--text-muted)]" />
                          <div className="min-w-0">
                            <div className="truncate text-sm text-white/80">
                              {Number.isFinite(Date.parse(entry.timestamp)) ? entryTime.format(new Date(entry.timestamp)) : '时间未知'}
                            </div>
                            <div className="mt-0.5 text-xs text-[var(--text-muted)]">{entry.openIds.length} 个账号</div>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-3">
                          {(() => {
                            if (entry.results.length === 0) return null
                            const allNormal = entry.results.every((result) => result.status === 'success')
                            const allLate = entry.results.every((result) => result.status === 'late_success')
                            const allLeave = entry.results.every((result) => result.status === 'leave')
                            const allSuccess = entry.results.every(isSuccessStatus)

                            if (allNormal) return <StatusBadge status="success" label="打卡完成" />
                            if (allLate) return <StatusBadge status="warning" label="补打卡完成" />
                            if (allLeave) return <StatusBadge status="info" label="已请假" />
                            if (allSuccess) return <StatusBadge status="success" label="全部正常完成" />
                            if (entry.results.some(isSuccessStatus)) return <StatusBadge status="warning" label="部分成功" />
                            return <StatusBadge status="error" label="打卡失败" />
                          })()}
                          <ChevronDown size={16} className={`history-chevron ${expanded.has(entry.id) ? 'is-open' : ''}`} />
                        </div>
                      </button>

                      <AnimatePresence initial={false}>
                        {expanded.has(entry.id) && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: reduce ? 0 : 0.16 }}
                            className="overflow-hidden"
                          >
                            <div className="space-y-1 border-t border-white/[0.07] px-3 pb-3 pt-2">
                              {entry.results.map((result, index) => {
                                const isNormal = result.status === 'success'
                                const isLate = result.status === 'late_success'
                                const isLeave = result.status === 'leave'
                                const iconColor = isNormal ? 'text-green-400' : isLeave ? 'text-violet-300' : isLate ? 'text-amber-300' : 'text-red-300'
                                const textColor = isNormal ? 'text-green-300/80' : isLeave ? 'text-violet-200/80' : isLate ? 'text-amber-200/80' : 'text-red-200/80'
                                const label = isNormal ? '打卡完成' : isLate ? '补打卡完成' : isLeave ? (result.message || '已请假') : result.message

                                return (
                                  <div key={index} className="flex items-center gap-2 py-1 text-xs">
                                    {isNormal || isLate || isLeave ? (
                                      <CheckCircle2 size={12} strokeWidth={1.8} className={`${iconColor} shrink-0`} />
                                    ) : (
                                      <XCircle size={12} strokeWidth={1.8} className={`${iconColor} shrink-0`} />
                                    )}
                                    <div className="min-w-0 flex-1">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {result.userName && <span className="font-medium text-white/75">{result.userName}</span>}
                                        {result.accountNo && <span className="text-[var(--text-muted)]">{result.accountNo}</span>}
                                        {result.taskName && <span className="text-[var(--text-muted)]">{result.taskName}</span>}
                                      </div>
                                      <div className="mt-0.5 flex flex-wrap items-center gap-2">
                                        <span className="font-mono text-[var(--text-muted)]">{result.openId.slice(0, 16)}...</span>
                                        <span className={textColor}>{label}</span>
                                      </div>
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
