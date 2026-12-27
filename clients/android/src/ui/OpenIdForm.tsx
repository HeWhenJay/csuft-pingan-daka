import { useState } from 'react'
import { maskOpenId, maskUserName } from '../core/privacy'

interface Props {
  savedOpenId: string
  nickname: string
  onSave: (openId: string, nickname: string) => void
  onClear: () => void
  disabled?: boolean
}

export default function OpenIdForm({ savedOpenId, nickname, onSave, onClear, disabled }: Props) {
  const [inputOpenId, setInputOpenId] = useState('')
  const [inputNickname, setInputNickname] = useState('')
  const [showOpenId, setShowOpenId] = useState(false)

  const handleSave = () => {
    const openId = inputOpenId.trim() || savedOpenId
    if (!openId) return
    onSave(openId, inputNickname.trim() || nickname)
    setInputOpenId('')
    setInputNickname('')
  }

  return (
    <div className="space-y-3">
      {savedOpenId ? (
        <div className="rounded-xl border border-white/10 bg-white/5 p-3">
          <div className="flex items-center justify-between mb-1">
            <div className="text-xs text-white/40">当前 OpenId</div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowOpenId(!showOpenId)}
                className="text-xs text-blue-400/60 hover:text-blue-400 transition-colors"
              >
                {showOpenId ? '隐藏' : '显示'}
              </button>
              <button
                onClick={() => {
                  onClear()
                  setShowOpenId(false)
                }}
                disabled={disabled}
                className="text-xs text-red-400/50 hover:text-red-400 disabled:opacity-30 transition-colors"
              >
                清除
              </button>
            </div>
          </div>
          <div className="text-sm text-white/80 font-mono break-all">
            {showOpenId ? savedOpenId : maskOpenId(savedOpenId)}
          </div>
          {nickname && (
            <div className="text-xs text-white/50 mt-1">
              昵称: {maskUserName(nickname)}
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3">
          <div className="text-xs text-amber-400/80">尚未设置 OpenId，请输入后保存。</div>
        </div>
      )}

      <div className="space-y-2">
        <input
          type="text"
          value={inputOpenId}
          onChange={(e) => setInputOpenId(e.target.value)}
          placeholder={savedOpenId ? '输入新 OpenId 替换当前' : '请输入 OpenId'}
          disabled={disabled}
          className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 placeholder-white/20 focus:border-blue-500/50 focus:outline-none disabled:opacity-40"
        />
        <input
          type="text"
          value={inputNickname}
          onChange={(e) => setInputNickname(e.target.value)}
          placeholder="昵称（选填）"
          disabled={disabled}
          className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 placeholder-white/20 focus:border-blue-500/50 focus:outline-none disabled:opacity-40"
        />
      </div>

      <button
        onClick={handleSave}
        disabled={disabled || (!inputOpenId.trim() && !savedOpenId)}
        className="w-full rounded-lg bg-blue-600/80 py-2 text-sm font-medium text-white hover:bg-blue-600 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
      >
        保存 OpenId
      </button>
    </div>
  )
}
