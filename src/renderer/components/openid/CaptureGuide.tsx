import { useState, useEffect, useCallback } from 'react'
import { Play, Square, CheckCircle2, Loader2, AlertCircle, ExternalLink, Info, ClipboardPaste, ShieldAlert } from 'lucide-react'
import StatusBadge from '../common/StatusBadge'
import type { CaptureProgressEvent } from '@shared/ipc-channels'

const api = window.electronAPI

interface CaptureGuideProps {
  onCaptured: () => void
}

const steps = [
  { id: 1, title: '启动抓包代理', desc: '软件自动检测并启动代理服务 (快速模式)' },
  { id: 2, title: '安装抓包证书', desc: '软件自动设置代理并打开证书页面，请在浏览器中安装 Windows 证书' },
  { id: 3, title: '打开微信小程序', desc: '启动微信并进入学生工作部小程序' },
  { id: 4, title: '退出登录后重新登录', desc: '在小程序内退出登录，然后重新登录触发 OpenId 请求' },
  { id: 5, title: '自动捕获并验证', desc: '软件自动捕获 OpenId 并验证保存' },
]

export default function CaptureGuide({ onCaptured }: CaptureGuideProps) {
  const [isCapturing, setIsCapturing] = useState(false)
  const [currentStep, setCurrentStep] = useState(0)
  const [status, setStatus] = useState<CaptureProgressEvent['type'] | 'idle'>('idle')
  const [message, setMessage] = useState('')
  const [capturedOpenId, setCapturedOpenId] = useState('')
  const [userName, setUserName] = useState('')
  const [logs, setLogs] = useState<string[]>([])
  const [pasteText, setPasteText] = useState('')
  const [extractedCandidates, setExtractedCandidates] = useState<string[]>([])
  const [isSaving, setIsSaving] = useState(false)

  const addLog = useCallback((msg: string) => {
    setLogs((prev) => [...prev.slice(-50), `[${new Date().toLocaleTimeString()}] ${msg}`])
  }, [])

  const validateAndSaveOpenId = useCallback(async (openId: string) => {
    setIsSaving(true)
    setCapturedOpenId(openId)
    setStatus('validating')
    setMessage('正在验证 OpenId...')
    addLog(`验证: ${openId.substring(0, 10)}...`)

    try {
      const result = await api?.openId.validate(openId)

      if (result?.valid) {
        setUserName(result.userName || '')
        addLog(`验证成功: ${result.userName || result.accountNo || openId.substring(0, 10)}`)

        const savedId = {
          id: Date.now().toString(36),
          openId,
          nickname: result.userName || '未命名',
          accountNo: result.accountNo || '',
          userName: result.userName || '',
          schoolName: result.schoolName || '',
          createdAt: new Date().toISOString(),
          lastUsedAt: new Date().toISOString(),
          isValid: true,
        }

        await api?.openId.save(savedId)
        addLog('已保存到本地')

        // Auto-stop capture if running (mitmweb + watchers)
        if (isCapturing) {
          await api?.openId.captureStop()
          addLog('抓包代理已自动停止')
        }

        setIsCapturing(false)
        setStatus('validated')
        setMessage('OpenId 已验证并保存，代理已关闭，系统代理已自动恢复。')
        onCaptured()
      } else {
        setStatus('error')
        setMessage(`验证失败: ${result?.error || '未知错误'}`)
        addLog(`验证失败: ${result?.error || '未知错误'}`)
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setStatus('error')
      setMessage(`操作失败: ${msg}`)
      addLog(`操作失败: ${msg}`)
    } finally {
      setIsSaving(false)
    }
  }, [addLog, onCaptured, isCapturing])

  useEffect(() => {
    const unsub = api?.openId.onCaptureProgress((event) => {
      // Log events go to log area only, don't change status/step
      if (event.type === 'log') {
        addLog(event.message)
        return
      }

      setStatus(event.type)
      setMessage(event.message)
      addLog(event.message)

      switch (event.type) {
        case 'checking_env':
        case 'starting_debugger':
          setCurrentStep(1)
          break
        case 'proxy_ready':
        case 'certificate_setup':
          setCurrentStep(2)
          break
        case 'waiting_for_wechat':
          setCurrentStep(3)
          break
        case 'waiting_for_login':
          setCurrentStep(4)
          break
        case 'captured':
          if (event.openId) {
            setCurrentStep(5)
            validateAndSaveOpenId(event.openId)
          }
          break
        case 'proxy_status':
          setCurrentStep(2)
          break
        case 'validated':
          if (event.userName) {
            setUserName(event.userName)
          }
          break
        case 'error':
          setIsCapturing(false)
          break
      }
    })

    return () => { unsub?.() }
  }, [addLog, onCaptured, validateAndSaveOpenId])

  const startCapture = async () => {
    setIsCapturing(true)
    setLogs([])
    setCurrentStep(0)
    setStatus('idle')
    setCapturedOpenId('')
    setUserName('')
    setExtractedCandidates([])
    setIsSaving(false)
    await api?.openId.captureStart()
  }

  const stopCapture = async () => {
    await api?.openId.captureStop()
    setIsCapturing(false)
    setStatus('idle')
    setMessage('抓取已停止')
    addLog('抓取已停止。请关闭系统代理')
  }

  const extractFromPaste = () => {
    if (!pasteText.trim()) return
    const patterns = [
      /["']openid["']\s*:\s*["']([a-zA-Z0-9_-]{20,64})["']/gi,
      /["']openId["']\s*:\s*["']([a-zA-Z0-9_-]{20,64})["']/gi,
      /[?&](?:openid|openId)=([a-zA-Z0-9_-]{20,64})(?:&|#|$)/gi,
      /["']data["']\s*:\s*["']([a-zA-Z0-9_-]{20,64})["']/gi,
    ]
    const found: string[] = []
    for (const pattern of patterns) {
      let match: RegExpExecArray | null
      while ((match = pattern.exec(pasteText)) !== null) {
        if (!found.includes(match[1])) {
          found.push(match[1])
        }
      }
    }
    setExtractedCandidates(found)
    if (found.length > 0) {
      addLog(`从粘贴文本提取到 ${found.length} 个候选 OpenId`)
    } else {
      addLog('未从粘贴文本中提取到 OpenId')
    }
  }

  const advanceStep = (step: number, msg: string) => {
    setCurrentStep(step)
    setMessage(msg)
    addLog(msg)
  }

  const getStatusBadge = () => {
    switch (status) {
      case 'idle': return <StatusBadge status="idle" label="就绪" />
      case 'checking_env':
      case 'starting_debugger': return <StatusBadge status="loading" label="准备中" pulse />
      case 'waiting_for_login': return <StatusBadge status="info" label="等待登录" pulse />
      case 'proxy_status': return <StatusBadge status="info" label="代理运行中" pulse />
      case 'captured':
      case 'validating': return <StatusBadge status="loading" label="验证中" pulse />
      case 'validated': return <StatusBadge status="success" label="抓取成功" />
      case 'error': return <StatusBadge status="error" label="抓取失败" />
      default: return null
    }
  }

  const getStepStatus = (stepId: number) => {
    const isActive = currentStep === stepId
    const isDone = currentStep > stepId
    const isError = status === 'error' && currentStep === stepId
    return { isActive, isDone, isError }
  }

  return (
    <div className="capture-guide" aria-busy={isCapturing || isSaving}>
      <div className="capture-status-deck">
        <div className="capture-status-deck__copy">
          <p className="capture-status-deck__eyebrow">自动抓取</p>
          <div
            className={`capture-status-deck__message ${status === 'error' ? 'capture-status-deck__message--error' : ''}`}
            aria-live="polite"
          >
            {message || '等待开始抓取'}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {getStatusBadge()}
          {isSaving && <Loader2 size={13} className="capture-step__spinner animate-spin" />}
        </div>
      </div>

      <ol className="capture-step-rail" aria-label="自动抓取步骤">
        {steps.map((step) => {
          const { isActive, isDone, isError } = getStepStatus(step.id)
          return (
            <li
              key={step.id}
              className={`capture-step ${
                isActive ? 'capture-step--active' : isDone ? 'capture-step--done' : isError ? 'capture-step--error' : ''
              }`}
            >
              <div className="capture-step__node">
                {isDone ? <CheckCircle2 size={15} /> : step.id}
              </div>
              <div className="capture-step__content">
                <div className="capture-step__title">{step.title}</div>
                <div className="capture-step__desc">{step.desc}</div>
              </div>
              {isActive && !isDone && <Loader2 size={15} className="capture-step__spinner animate-spin" />}
              {isError && <AlertCircle size={15} className="text-red-400" />}

              {isCapturing && currentStep === 2 && step.id === 2 && (
                <div className="capture-step__actions">
                  <button
                    onClick={async () => {
                      try { await api?.openId.openCertPage() } catch { window.open('http://mitm.it', '_blank') }
                    }}
                    className="btn-liquid-ghost text-xs"
                  >
                    <ExternalLink size={12} /> 重新打开证书页面
                  </button>
                  <button
                    onClick={() => advanceStep(3, '请打开微信，进入中南林业科技大学学生工作部小程序。')}
                    className="btn-liquid text-xs"
                  >
                    我已安装证书，下一步
                  </button>
                </div>
              )}

              {isCapturing && currentStep === 3 && step.id === 3 && (
                <div className="capture-step__actions">
                  <button
                    onClick={() => advanceStep(4, '请在小程序内退出登录，然后重新登录以触发 OpenId 请求。')}
                    className="btn-liquid text-xs"
                  >
                    我已打开小程序，下一步
                  </button>
                </div>
              )}
            </li>
          )
        })}
      </ol>

      {!isCapturing && status === 'idle' && (
        <div className="capture-note glass-info">
          <Info size={15} className="capture-note__icon text-[var(--aqua)]" />
          <div className="capture-note__body">
            <p className="capture-note__title">快速抓包流程：</p>
            <ol className="list-decimal list-inside space-y-0.5">
              <li>点击"开始抓取"，软件自动启动代理并设置系统代理</li>
              <li>浏览器自动打开 http://mitm.it，下载安装 Windows 证书</li>
              <li>打开微信，进入学生工作部小程序</li>
              <li>如已登录，<span className="text-amber-300/80">先退出登录</span>，再重新登录</li>
              <li>软件自动捕获、验证并保存 OpenId</li>
              <li>完成后<span className="text-amber-300/80">软件自动恢复系统代理设置</span></li>
            </ol>
            <p className="mt-1.5 text-white/35">本应用已内置 mitmproxy，无需额外安装。代理启动后会自动设置系统代理并打开证书页面，用户只需手动安装证书。</p>
          </div>
        </div>
      )}

      {isCapturing && (
        <div className="capture-note glass-warning">
          <ShieldAlert size={15} className="capture-note__icon text-amber-300/80" />
          <div className="capture-note__body text-amber-100/70">
            <p className="capture-note__title text-amber-100/85">安全提示</p>
            <p>抓包仅用于一次性获取 OpenId。完成后软件会自动关闭代理并恢复系统代理设置。勿将代理暴露到公网。</p>
          </div>
        </div>
      )}

      {status === 'error' && (
        <div className="capture-error-panel glass-error space-y-2">
          <div className="text-xs font-medium text-red-200/85">故障排除：</div>
          {message.includes('mitmweb') || message.includes('mitmproxy') ? (
            <div className="text-xs text-white/45 space-y-1">
              <p>未找到抓包工具。请检查：</p>
              <p>1. 确认 CSUFT-Safe-Checkin.exe 与 tools 文件夹在同一目录</p>
              <p>2. 确认 tools/mitmproxy/bin/mitmdump.exe 存在</p>
              <p>3. 或重新解压 CSUFT-Safe-Checkin-Complete-Package.7z，确保 tools 目录完整</p>
              <p>4. 也可使用下方"粘贴提取"功能</p>
            </div>
          ) : message.includes('代理') || message.includes('端口') ? (
            <div className="text-xs text-white/45 space-y-1">
              <p>代理端口异常，请检查：</p>
              <p>1. 端口 8888/8889 是否被其他程序占用</p>
              <p>2. 关闭已有 mitmweb 后点击"开始抓取"</p>
            </div>
          ) : (
            <div className="text-xs text-white/45 space-y-1">
              <p>1. 确认代理已启动（查看上方状态）</p>
              <p>2. 软件会自动设置系统代理，如失败请查看日志</p>
              <p>3. 确认已安装 mitmproxy 证书（可点"打开证书安装页面"）</p>
              <p>4. 确认微信已打开并进入小程序</p>
            </div>
          )}
        </div>
      )}

      {userName && status === 'validated' && (
        <div className="capture-success-panel glass-success flex items-center gap-3">
          <CheckCircle2 size={18} className="text-green-400" />
          <div>
            <div className="text-sm font-medium text-white/90">{userName}</div>
            <div className="text-xs text-white/50">OpenId 验证成功，已自动保存</div>
          </div>
        </div>
      )}

      <div className="capture-action-dock">
        {!isCapturing ? (
          <button onClick={startCapture} className="capture-action-dock__primary btn-liquid" disabled={isSaving}>
            <Play size={14} /> {isSaving ? '保存中...' : '开始抓取'}
          </button>
        ) : (
          <button onClick={stopCapture} className="capture-action-dock__primary btn-liquid-danger" disabled={isSaving}>
            <Square size={14} /> 停止抓取
          </button>
        )}
        <button
          onClick={async () => {
            try {
              await api?.openId.openCertPage()
            } catch {
              window.open('http://mitm.it', '_blank')
            }
          }}
          className="btn-liquid-ghost text-xs"
          title="重新打开证书安装页面"
        >
          <ExternalLink size={12} /> 打开证书安装页面
        </button>
        <button
          onClick={async () => {
            try {
              await api?.openId.capturePanel()
            } catch {
              window.open('http://127.0.0.1:8889', '_blank')
            }
          }}
          className="btn-liquid-ghost text-xs"
          title="按需启动 mitmweb 调试面板，查看/调试流量"
        >
          <ExternalLink size={12} /> 调试面板（可选）
        </button>
      </div>

      {!isCapturing && (
        <div className="capture-fallback surface-inset space-y-2">
          <div className="capture-fallback__label">
            <ClipboardPaste size={12} /> 粘贴提取（备用 — 从抓包工具面板中复制请求/响应内容粘贴到下方）
          </div>
          <textarea
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder="粘贴包含 openid 的 JSON 或 URL..."
            className="capture-textarea glass-input p-3 text-xs"
          />
          <button onClick={extractFromPaste} className="btn-liquid-ghost text-xs">
            提取 OpenId
          </button>

          {extractedCandidates.length > 0 && (
            <div className="space-y-1.5">
              {extractedCandidates.map((c, i) => (
                <div key={i} className="capture-candidate">
                  <div className="capture-candidate__value">{c.substring(0, 20)}...</div>
                  <button
                    onClick={() => validateAndSaveOpenId(c)}
                    disabled={isSaving}
                    className="btn-liquid-ghost px-3 py-1 text-xs disabled:opacity-50"
                  >
                    {isSaving ? '验证中...' : '验证并保存'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {logs.length > 0 && (
        <div className="capture-log-terminal">
          <div className="capture-log-terminal__header">抓取日志</div>
          <div className="capture-log-terminal__body">
            {logs.map((log, i) => (
              <div key={i}>{log}</div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
