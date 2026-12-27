import { useRef, useState } from 'react'
import { Check, X, Loader2, User, Hash, Building } from 'lucide-react'

const api = window.electronAPI

interface OpenIdInputProps {
  onSaved: () => void
}

export default function OpenIdInput({ onSaved }: OpenIdInputProps) {
  const [openId, setOpenId] = useState('')
  const [validatedOpenId, setValidatedOpenId] = useState('')
  const [nickname, setNickname] = useState('')
  const [validating, setValidating] = useState(false)
  const [validationResult, setValidationResult] = useState<{
    valid: boolean
    userName?: string
    accountNo?: string
    schoolName?: string
    error?: string
  } | null>(null)
  const validateSeq = useRef(0)

  const handleOpenIdChange = (value: string) => {
    validateSeq.current += 1
    setOpenId(value)
    setValidationResult(null)
    setValidatedOpenId('')
    setValidating(false)
  }

  const handleValidate = async () => {
    if (!openId.trim()) return
    setValidating(true)
    setValidationResult(null)
    const seq = ++validateSeq.current
    const currentOpenId = openId.trim()
    try {
      const result = await api?.openId.validate(currentOpenId)
      // 竞态保护：只有最新请求的结果才生效
      if (seq === validateSeq.current && openId.trim() === currentOpenId) {
        setValidationResult(result ?? { valid: false, error: '验证服务不可用' })
        setValidatedOpenId(currentOpenId)
      }
    } catch {
      if (seq === validateSeq.current) {
        setValidationResult({ valid: false, error: '验证请求失败' })
      }
    } finally {
      if (seq === validateSeq.current) {
        setValidating(false)
      }
    }
  }

  const handleSave = async () => {
    // 确保当前输入与验证时的 OpenId 一致
    if (!validationResult?.valid || openId.trim() !== validatedOpenId) return
    await api?.openId.save({
      id: Date.now().toString(36),
      openId: openId.trim(),
      nickname: nickname || validationResult.userName || '未命名',
      accountNo: validationResult.accountNo || '',
      userName: validationResult.userName || '',
      schoolName: validationResult.schoolName || '',
      createdAt: new Date().toISOString(),
      lastUsedAt: new Date().toISOString(),
      isValid: true,
    })
    setOpenId('')
    setNickname('')
    setValidationResult(null)
    onSaved()
  }

  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="manual-id" className="text-sm text-white/90 mb-2 block font-medium">OpenId</label>
        <div className="flex gap-2">
          <input
            type="text"
            value={openId}
            onChange={(e) => handleOpenIdChange(e.target.value)}
            id="manual-id" placeholder="粘贴从小程序获取的 OpenId..."
            className="glass-input flex-1 py-2 pl-4"
          />
          <button
            onClick={handleValidate}
            disabled={!openId.trim() || validating}
            className="btn-liquid px-4 py-2"
          >
            {validating ? <Loader2 size={14} className="animate-spin" /> : '验证'}
          </button>
        </div>
      </div>

      {/* Validation result */}
      {validationResult && (
        <div className={`p-4 rounded-xl ${validationResult.valid ? 'glass-success' : 'glass-error'}`}>
          {validationResult.valid ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Check size={16} className="text-green-400" />
                <span className="text-sm font-medium text-green-400">验证成功</span>
              </div>
              <div className="space-y-1.5 text-xs text-white/55">
                <div className="flex items-center gap-2"><User size={12} /> {validationResult.userName}</div>
                <div className="flex items-center gap-2"><Hash size={12} /> {validationResult.accountNo}</div>
                <div className="flex items-center gap-2"><Building size={12} /> {validationResult.schoolName}</div>
              </div>
              <div>
                <input
                  type="text"
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  aria-label="账号备注名" placeholder="为此账号添加备注名（可选）"
                  className="glass-input w-full py-1.5"
                />
              </div>
              <button onClick={handleSave} className="btn-liquid w-full justify-center">
                保存
              </button>
            </div>
          ) : (
            <div className="flex items-start gap-2">
              <X size={16} className="text-red-400 mt-0.5 shrink-0" />
              <div>
                <div className="text-sm font-medium text-red-400">验证失败</div>
                <div className="text-xs text-[var(--text-muted)] mt-0.5">{validationResult.error}</div>
              </div>
            </div>
          )}
        </div>
      )}

      {!validationResult && (
        <div className="input-help">
          <p className="mb-1 text-[var(--text-muted)]">如何获取 OpenId？</p>
          <ol className="list-decimal list-inside space-y-0.5 ml-1">
            <li>打开微信，进入"中南林业科技大学学生工作部"小程序</li>
            <li>切换到自动抓取标签页，点击"开始抓取"</li>
            <li>在小程序中登录你的账号</li>
            <li>系统会自动捕获并验证你的 OpenId</li>
          </ol>
        </div>
      )}
    </div>
  )
}
