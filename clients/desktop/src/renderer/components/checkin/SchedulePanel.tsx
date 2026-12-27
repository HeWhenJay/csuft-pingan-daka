import { useState, useEffect } from 'react'
import { Clock, AlertCircle } from 'lucide-react'
import type { ScheduleConfig } from '@shared/types'

const api = window.electronAPI

const DAY_LABELS = ['日', '一', '二', '三', '四', '五', '六']

const defaultSchedule: ScheduleConfig = {
  enabled: false,
  time: '22:00',
  daysOfWeek: [1, 2, 3, 4, 5, 6, 0],
  lastRunAt: null,
  nextRunAt: null,
}

export default function SchedulePanel() {
  const [schedule, setSchedule] = useState<ScheduleConfig>(defaultSchedule)
  const [schedulerStatus, setSchedulerStatus] = useState<{ enabled: boolean; nextRunAt: string | null }>({ enabled: false, nextRunAt: null })
  const [hasValidOpenId, setHasValidOpenId] = useState(true)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    loadSchedule()
  }, [])

  const loadSchedule = async () => {
    const data = await api?.settings.getAll()
    if (data) {
      setSchedule(data.schedule ?? defaultSchedule)
      setSchedulerStatus(data.schedulerStatus ?? { enabled: false, nextRunAt: null })
    }
    // Check if there are valid OpenIds
    const openIds = await api?.openId.list()
    setHasValidOpenId((openIds ?? []).some((o) => o.isValid))
    setLoading(false)
  }

  const updateSchedule = async (updates: Partial<ScheduleConfig>) => {
    const prevSchedule = schedule
    const newSchedule = { ...schedule, ...updates }

    setSchedule(newSchedule)
    setSaving(true)

    try {
      await api?.schedule.set(updates)
      const statusData = await api?.settings.getAll()
      if (statusData) {
        setSchedule(statusData.schedule ?? newSchedule)
        setSchedulerStatus(statusData.schedulerStatus ?? { enabled: false, nextRunAt: null })
      }
    } catch {
      setSchedule(prevSchedule)
    } finally {
      setSaving(false)
    }
  }

  const handleToggleEnabled = async () => {
    // 如果没有有效 OpenId，不允许启用
    if (!schedule.enabled && !hasValidOpenId) return
    setSaving(true)
    await updateSchedule({ enabled: !schedule.enabled })
    setSaving(false)
  }

  const toggleDay = (day: number) => {
    const days = schedule.daysOfWeek.includes(day)
      ? schedule.daysOfWeek.filter((d) => d !== day)
      : [...schedule.daysOfWeek, day].sort()
    if (days.length === 0) return
    updateSchedule({ daysOfWeek: days })
  }

  if (loading) {
    return (
      <div className="surface-panel p-4 flex items-center justify-center">
        <div className="w-4 h-4 border-2 border-white/[0.08] border-t-violet-300 rounded-full animate-spin" />
      </div>
    )
  }

  const locked = !schedule.enabled && !hasValidOpenId
  return (
    <section className="surface-panel schedule-panel">
      <header className="panel-heading">
        <h2><Clock size={18} />定时打卡</h2>
        <button
          role="switch"
          aria-checked={schedule.enabled}
          aria-label="定时打卡"
          onClick={handleToggleEnabled}
          disabled={saving || locked}
          className={`toggle-liquid ${schedule.enabled ? 'active' : ''}`}
          title={locked ? '请先添加有效 OpenId' : undefined}
        />
      </header>

      {!schedule.enabled ? (
        <div className="schedule-preview">
          <div><strong>{schedule.time}</strong><span>未开启</span></div>
          <div className="day-strip" aria-label="已设重复日期">
            {DAY_LABELS.map((day, index) => (
              <span key={index} data-selected={schedule.daysOfWeek.includes(index)}
                aria-label={`周${day}${schedule.daysOfWeek.includes(index) ? '已选' : '未选'}`}>{day}</span>
            ))}
          </div>
          <p>{locked ? '添加有效账号后可开启定时打卡' : '开启后，应用将在所选日期自动打卡'}</p>
        </div>
      ) : (
        <div className="schedule-editor">
          <label className="flex items-center justify-between">
            <span>时间 · UTC+8</span>
            <input
              type="time"
              value={schedule.time}
              onChange={(e) => updateSchedule({ time: e.target.value })}
              disabled={saving}
              className="glass-input py-1.5 text-sm w-28"
            />
          </label>
          <div className="day-strip" role="group" aria-label="重复日期">
            {DAY_LABELS.map((label, i) => (
              <button key={i} onClick={() => toggleDay(i)} disabled={saving}
                aria-pressed={schedule.daysOfWeek.includes(i)} aria-label={`周${label}`}>{label}</button>
            ))}
          </div>
          <div>
            下次执行{schedulerStatus.nextRunAt ? (
              <span className="text-green-300"> {new Date(schedulerStatus.nextRunAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}</span>
            ) : (
              <span className="text-amber-300"> 暂无下次执行时间，请检查重复日期。</span>
            )}
          </div>
          {schedule.lastRunAt && <div>上次执行 {new Date(schedule.lastRunAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}</div>}
          {!hasValidOpenId && <p className="text-amber-300"><AlertCircle size={14} className="inline" /> 当前没有有效 OpenId，定时打卡不会执行。请先在 OpenId 页面添加或抓取。</p>}
          <p>应用运行期间自动执行，重启后恢复调度。</p>
        </div>
      )}
    </section>
  )
}
