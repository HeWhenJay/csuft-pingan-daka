import { useState, useEffect, useRef } from 'react'

import { Info, AlertTriangle, CheckCircle2, XCircle, Clock } from 'lucide-react'
import type { CheckInProgressEvent } from '@shared/ipc-channels'

const api = window.electronAPI

interface LogLine {
  id: number
  type: CheckInProgressEvent['type']
  message: string
  timestamp: string
}

const iconMap: Record<string, typeof Info> = {
  log: Info,
  start: Info,
  finish: CheckCircle2,
  signInResult: CheckCircle2,
  signRecordResponse: CheckCircle2,
  error: XCircle,
  signTimeInvalid: AlertTriangle,
  wait: Clock,
}

const colorMap: Record<string, string> = {
  log: 'text-white/40',
  start: 'text-violet-300',
  finish: 'text-green-400',
  signInResult: 'text-green-400',
  taskInfos: 'text-violet-300',
  taskDetail: 'text-violet-300',
  recordStatus: 'text-white/50',
  signRecordResponse: 'text-green-400',
  error: 'text-red-400',
  signTimeInvalid: 'text-yellow-400',
  wait: 'text-white/25',
}

interface ProgressLogProps {
  isRunning: boolean
}

let logIdCounter = 0

export default function ProgressLog({ isRunning }: ProgressLogProps) {
  const [logs, setLogs] = useState<LogLine[]>([])
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const unsub = api?.checkIn.onProgress((event) => {
      const newLine: LogLine = {
        id: ++logIdCounter,
        type: event.type,
        message: event.message,
        timestamp: new Date().toLocaleTimeString(),
      }
      setLogs((prev) => {
        const next = [...prev, newLine]
        if (next.length > 200) return next.slice(-200)
        return next
      })
    })

    return () => { unsub?.() }
  }, [])

  useEffect(() => {
    const list = containerRef.current
    if (list) list.scrollTop = list.scrollHeight
  }, [logs])

  if (logs.length === 0) {
    return <p className="log-empty" role="status">{isRunning ? '正在等待进度…' : '暂无日志，开始签到后此处将显示实时进度'}</p>
  }

  return (
    <div ref={containerRef} role="log" aria-label="签到进度" className="terminal-surface">
      {logs.map((log) => {
        const Icon = iconMap[log.type] ?? Info
        const color = colorMap[log.type] ?? 'text-[var(--text-secondary)]'
        return (
          <div key={log.id} className="log-line">
            <time>{log.timestamp}</time>
            <Icon size={14} className={color} />
            <span>{log.message}</span>
          </div>
        )
      })}
    </div>
  )
}
