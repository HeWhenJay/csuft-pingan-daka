import { useState, useEffect } from 'react'
import { Save, RotateCcw, Info, SlidersHorizontal, Monitor, Bell, PanelBottom, Power } from 'lucide-react'
import GlassPanel from '../layout/GlassPanel'
import type { AppSettings } from '@shared/types'

const api = window.electronAPI

const defaultSettings: AppSettings = {
  minDelayMs: 1000,
  maxDelayMs: 3000,
  gpsOffsetMax: 0.001,
  enableNotifications: true,
  minimizeToTray: true,
  autoLaunch: false,
}

export default function SettingsPanel() {
  const [settings, setSettings] = useState<AppSettings>(defaultSettings)
  const [loading, setLoading] = useState(true)
  const [validationError, setValidationError] = useState('')
  const [saveMessage, setSaveMessage] = useState('')
  const [showResetConfirm, setShowResetConfirm] = useState(false)

  useEffect(() => {
    loadSettings()
  }, [])

  const loadSettings = async () => {
    const data = await api?.settings.getAll()
    if (data) {
      setSettings({ ...defaultSettings, ...data.settings })
    }
    setLoading(false)
  }

  const updateSettings = async (updates: Partial<AppSettings>) => {
    // NaN guard
    const safe: Partial<AppSettings> = {}
    for (const [k, v] of Object.entries(updates)) {
      if (typeof v === 'number' && Number.isNaN(v)) continue
      ;(safe as Record<string, unknown>)[k] = v
    }
    const newSettings = { ...settings, ...safe }
    setSettings(newSettings)
    setValidationError('')
    setSaveMessage('')
  }

  const validate = (): boolean => {
    if (settings.minDelayMs < 0) {
      setValidationError('最小延迟不能小于 0')
      return false
    }
    if (settings.maxDelayMs < settings.minDelayMs) {
      setValidationError('最大延迟不能小于最小延迟')
      return false
    }
    if (settings.gpsOffsetMax < 0) {
      setValidationError('GPS 偏移不能小于 0')
      return false
    }
    if (settings.gpsOffsetMax > 0.1) {
      setValidationError('GPS 偏移不能过大（建议不超过 0.01）')
      return false
    }
    setValidationError('')
    return true
  }

  const saveSettings = async () => {
    if (!validate()) return
    try {
      await api?.settings.set({ settings })
      setSaveMessage('设置已保存')
      setTimeout(() => setSaveMessage(''), 2000)
    } catch (err) {
      setValidationError(`保存失败: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  const resetSettings = async () => {
    setSettings(defaultSettings)
    try {
      await api?.settings.set({ settings: defaultSettings })
      setValidationError('')
      setSaveMessage('已恢复默认设置')
      setShowResetConfirm(false)
      setTimeout(() => setSaveMessage(''), 2000)
    } catch (err) {
      setValidationError(`重置失败: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  if (loading) {
    return (
      <GlassPanel title="设置" className="h-full">
        <div className="flex items-center justify-center py-8">
          <div className="w-5 h-5 border-2 border-white/[0.08] border-t-violet-300 rounded-full animate-spin" />
        </div>
      </GlassPanel>
    )
  }

  return (
    <div className="page-stack">
      <header className="page-title">
          <h1>设置</h1>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {validationError && <span role="alert" className="text-xs text-red-300">{validationError}</span>}
            {saveMessage && !validationError && <span role="status" className="text-xs text-green-300 animate-fade-in">{saveMessage}</span>}
            <button onClick={saveSettings} className="btn-liquid py-1.5 px-3 text-xs">
              <Save size={15} /> 保存
            </button>
            {showResetConfirm ? (
              <>
                <button onClick={resetSettings} className="btn-liquid-danger py-1.5 px-3 text-xs">
                  确认重置
                </button>
                <button onClick={() => setShowResetConfirm(false)} className="btn-liquid-ghost py-1.5 px-3 text-xs">
                  取消
                </button>
              </>
            ) : (
              <button onClick={() => setShowResetConfirm(true)} className="btn-liquid-ghost py-1.5 px-3 text-xs">
                <RotateCcw size={15} /> 重置
              </button>
            )}
          </div>
      </header>
      <div className="settings-grid">
        <section className="surface-panel">
          <header className="panel-heading"><h2><SlidersHorizontal size={18} />签到参数</h2></header>
          <div className="panel-body space-y-5">
          {/* Request delay range */}
          <div>
            <label className="text-sm text-white/90 block mb-2 tracking-wide">请求延迟 (毫秒)</label>
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <span className="text-xs text-[var(--text-muted)] block mb-1">最小</span>
                <input
                  type="number"
                  aria-label="最小请求延迟" value={settings.minDelayMs}
                  onChange={(e) => updateSettings({ minDelayMs: Number(e.target.value) })}
                  className="glass-input w-full py-1.5 text-center"
                  style={{ textAlign: 'center' }}
                  min={500}
                  max={10000}
                  step={100}
                />
              </div>
              <span className="text-[var(--text-muted)] mt-4">至</span>
              <div className="min-w-0 flex-1">
                <span className="text-xs text-[var(--text-muted)] block mb-1">最大</span>
                <input
                  type="number"
                  aria-label="最大请求延迟" value={settings.maxDelayMs}
                  onChange={(e) => updateSettings({ maxDelayMs: Number(e.target.value) })}
                  className="glass-input w-full py-1.5 text-center"
                  style={{ textAlign: 'center' }}
                  min={1000}
                  max={15000}
                  step={100}
                />
              </div>
            </div>
            <p className="mt-1 text-xs text-[var(--text-muted)]">两次 API 调用之间的随机等待时间</p>
          </div>

          {/* GPS offset */}
          <div>
            <label className="text-sm text-white/90 block mb-2 tracking-wide">GPS 偏移范围</label>
            <input
              type="number"
              aria-label="GPS 偏移范围" value={settings.gpsOffsetMax}
              onChange={(e) => updateSettings({ gpsOffsetMax: Number(e.target.value) })}
              className="glass-input w-full py-1.5 text-center"
              style={{ textAlign: 'center' }}
              min={0.0001}
              max={0.01}
              step={0.0001}
            />
            <p className="mt-1 text-xs text-[var(--text-muted)]">以宿舍坐标为基准，0.001° 约为 111 米</p>
          </div>

          </div>
        </section>
        <section className="surface-panel">
          <header className="panel-heading"><h2><Monitor size={18} />应用行为</h2></header>
          <div className="panel-body preferences">
          <div className="flex items-center justify-between py-2">
            <div>
              <span className="preference-title"><Bell size={16} />桌面通知</span>
              <p className="text-xs text-[var(--text-muted)]">定时签到完成后发送 Windows 通知</p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={settings.enableNotifications}
                onChange={(e) => updateSettings({ enableNotifications: e.target.checked })}
                aria-label="启用桌面通知"
                className="sr-only peer"
              />
              <div className={`toggle-liquid ${settings.enableNotifications ? 'active' : ''}`} />
            </label>
          </div>

          {/* Tray toggle */}
          <div className="flex items-center justify-between py-2">
            <div>
              <span className="preference-title"><PanelBottom size={16} />最小化到托盘</span>
              <p className="text-xs text-[var(--text-muted)]">关闭窗口时最小化到系统托盘而非退出</p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={settings.minimizeToTray}
                onChange={(e) => updateSettings({ minimizeToTray: e.target.checked })}
                aria-label="最小化到系统托盘"
                className="sr-only peer"
              />
              <div className={`toggle-liquid ${settings.minimizeToTray ? 'active' : ''}`} />
            </label>
          </div>

          {/* Auto launch toggle */}
          <div className="flex items-center justify-between py-2">
            <div>
              <span className="preference-title"><Power size={16} />开机自启动</span>
              <p className="text-xs text-[var(--text-muted)]">系统启动时自动运行 CSUFT Safe Checkin</p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={settings.autoLaunch}
                onChange={(e) => updateSettings({ autoLaunch: e.target.checked })}
                aria-label="开机时自动启动应用"
                className="sr-only peer"
              />
              <div className={`toggle-liquid ${settings.autoLaunch ? 'active' : ''}`} />
            </label>
          </div>
          </div>
        </section>
      </div>
      <section className="surface-panel about">
        <header className="panel-heading">
          <h2><Info size={18} />关于</h2>
          <span>CSUFT Safe Checkin v2.0.0</span>
        </header>
        <div className="panel-body">
          <p className="mt-2 text-xs leading-relaxed text-[var(--text-muted)]">
            本软件仅供学习研究使用，请勿用于任何非法用途。
            使用者需自行承担使用后果与责任。
          </p>
        </div>
      </section>
    </div>
  )
}
