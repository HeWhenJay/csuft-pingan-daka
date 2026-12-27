import { useState, useEffect } from 'react'
import { Trash2, CheckCircle2, AlertCircle, User, RefreshCw, Copy, Check } from 'lucide-react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import type { SavedOpenId } from '@shared/types'

const api = window.electronAPI

export default function OpenIdList() {
  const reduce = useReducedMotion()
  const [openIds, setOpenIds] = useState<SavedOpenId[]>([])
  const [loading, setLoading] = useState(true)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const loadList = async () => {
    setLoading(true)
    const list = await api?.openId.list()
    setOpenIds(list ?? [])
    setLoading(false)
  }

  useEffect(() => {
    loadList()
  }, [])

  const handleDelete = async (id: string) => {
    await api?.openId.delete(id)
    setDeleteTarget(null)
    loadList()
  }

  const handleCopy = async (openId: string) => {
    try {
      await navigator.clipboard.writeText(openId)
      setCopiedId(openId)
      setTimeout(() => setCopiedId(null), 2000)
    } catch {
      // Fallback for environments without clipboard API
    }
  }

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })
    } catch {
      return '-'
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-8">
        <div className="w-5 h-5 border-2 border-white/[0.08] border-t-violet-300 rounded-full animate-spin" />
      </div>
    )
  }

  if (openIds.length === 0) {
    return (
      <div className="text-center py-8">
        <User size={28} className="text-[var(--brand)] mx-auto mb-2" />
        <div className="text-sm text-[var(--text-muted)]">暂无保存的 OpenId</div>
        <div className="text-xs text-[var(--text-muted)] mt-1">通过自动抓取或手动输入添加</div>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      {/* Refresh button */}
      <div className="flex items-center justify-between">
        <span className="text-xs text-[var(--text-muted)]">{openIds.length} 个账号</span>
        <button
          onClick={loadList}
          disabled={loading}
          className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs text-[var(--text-muted)] hover:text-white/50 transition-colors disabled:opacity-30"
        >
          <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> 刷新
        </button>
      </div>

      <AnimatePresence>
        {openIds.map((item) => (
          <motion.div
            key={item.id}
            initial={false}
            transition={{ duration: reduce ? 0 : .18 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="surface-inset surface-interactive flex items-center justify-between p-3"
          >
            <div className="flex min-w-0 items-center gap-3 break-all">
              <div className="w-9 h-9 shrink-0 rounded-full bg-white/[0.05] border border-white/[0.06] flex items-center justify-center">
                <User size={15} className="text-[var(--text-muted)]" />
              </div>
              <div>
                <div className="text-sm font-medium text-white/75">
                  {item.nickname || item.userName || '未命名'}
                </div>
                <div className="text-xs text-[var(--text-muted)] space-y-0.5">
                  <div>
                    {item.userName && <span>{item.userName}</span>}
                    {item.accountNo && <span> · {item.accountNo}</span>}
                    {item.schoolName && <span> · {item.schoolName}</span>}
                  </div>
                  <div className="text-[var(--text-muted)] flex items-center gap-2">
                    <span className="font-mono">{item.openId.slice(0, 20)}…</span>
                    <span>·</span>
                    <span>{formatDate(item.createdAt)}</span>
                  </div>
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {item.isValid ? (
                <span className="flex items-center gap-1 text-xs text-green-300"><CheckCircle2 size={14} />有效</span>
              ) : (
                <span className="flex items-center gap-1 text-xs text-red-300"><AlertCircle size={14} />失效</span>
              )}
              <button
                onClick={() => handleCopy(item.openId)}
                className="p-1.5 rounded-lg hover:bg-white/[0.06] text-[var(--text-muted)] hover:text-violet-300 transition-all"
                title="复制 OpenId"
              >
                {copiedId === item.openId ? <Check size={14} className="text-green-400" /> : <Copy size={14} />}
              </button>
              {deleteTarget === item.id ? (
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => handleDelete(item.id)}
                    className="p-1.5 rounded-lg bg-red-400/15 text-red-400 hover:bg-red-400/25 transition-all"
                    title="确认删除"
                  >
                    <Trash2 size={14} />
                  </button>
                  <button
                    onClick={() => setDeleteTarget(null)}
                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-muted)] transition-all"
                    title="取消"
                  >
                    <AlertCircle size={14} />
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setDeleteTarget(item.id)}
                  title="删除账号"
                  className="p-1.5 rounded-lg hover:bg-white/[0.06] text-[var(--text-muted)] hover:text-red-400 transition-all"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
