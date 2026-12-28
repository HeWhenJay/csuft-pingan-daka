import { useState, useEffect, useCallback } from 'react'
import { Minus, Square, Copy, X } from 'lucide-react'

export default function TitleBar() {
  const [isMaximized, setIsMaximized] = useState(false)
  const isMac = window.electronAPI?.platform === 'darwin'

  useEffect(() => {
    if (isMac) return
    const api = window.electronAPI
    if (!api?.window) return
    api.window.isMaximized().then(setIsMaximized).catch(() => {})
    const unsub = api.window.onMaximizeChange(setIsMaximized)
    return () => { unsub?.() }
  }, [isMac])

  const callWindow = useCallback((action: 'minimize' | 'maximize' | 'close') => {
    const api = window.electronAPI
    if (!api?.window) return
    if (action === 'minimize') api.window.minimize()
    else if (action === 'maximize') api.window.maximize()
    else api.window.close()
  }, [])

  return (
    <div className="titlebar-shell flex h-9 items-center">
      <div className="titlebar-drag h-full flex-1" />
      {!isMac && (
        <div className="titlebar-no-drag flex h-full items-center gap-0.5 pr-2">
        <button
          onClick={() => callWindow('minimize')}
          className="group flex h-8 w-10 items-center justify-center rounded-md transition-colors hover:bg-white/[0.07]"
          aria-label="最小化"
        >
          <Minus size={14} strokeWidth={1.8} className="pointer-events-none text-white/70 transition-colors group-hover:text-white/80" />
        </button>
        <button
          onClick={() => callWindow('maximize')}
          className="group flex h-8 w-10 items-center justify-center rounded-md transition-colors hover:bg-white/[0.07]"
          aria-label={isMaximized ? '还原' : '最大化'}
        >
          {isMaximized ? (
            <Copy size={12} strokeWidth={1.8} className="pointer-events-none text-white/70 transition-colors group-hover:text-white/80" />
          ) : (
            <Square size={12} strokeWidth={1.8} className="pointer-events-none text-white/70 transition-colors group-hover:text-white/80" />
          )}
        </button>
        <button
          onClick={() => callWindow('close')}
          className="group flex h-8 w-10 items-center justify-center rounded-md transition-colors hover:bg-[#c44e4e]"
          aria-label="关闭"
        >
          <X size={14} strokeWidth={1.8} className="pointer-events-none text-white/70 transition-colors group-hover:text-white/95" />
        </button>
      </div>
      )}
    </div>
  )
}
