import { motion, useReducedMotion } from 'framer-motion'

type Status = 'idle' | 'loading' | 'success' | 'error' | 'warning' | 'info'

interface StatusBadgeProps {
  status: Status
  label: string
  pulse?: boolean
}

const statusStyles: Record<Status, string> = {
  idle: 'bg-white/[0.04] text-[var(--text-secondary)] border-white/[0.06]',
  loading: 'bg-violet-300/[0.10] text-violet-300/90 border-violet-300/25',
  success: 'bg-green-400/[0.08] text-green-400/80 border-green-400/20',
  error: 'bg-red-400/[0.08] text-red-400/80 border-red-400/20',
  warning: 'bg-yellow-400/[0.08] text-yellow-400/80 border-yellow-400/20',
  info: 'bg-violet-300/[0.10] text-violet-300/90 border-violet-300/25',
}

const dotColors: Record<Status, string> = {
  idle: 'bg-[var(--brand)]',
  loading: 'bg-violet-300 animate-pulse',
  success: 'bg-green-400',
  error: 'bg-red-400',
  warning: 'bg-yellow-400',
  info: 'bg-violet-300',
}

export default function StatusBadge({ status, label, pulse }: StatusBadgeProps) {
  const reduceMotion = useReducedMotion()

  return (
    <motion.span
      initial={reduceMotion ? false : { scale: 0.9, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ duration: reduceMotion ? 0 : 0.16, ease: 'easeOut' }}
      className={`inline-flex max-w-full break-all items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${statusStyles[status]} ${
        pulse ? 'animate-pulse-glow' : ''
      }`}
    >
      <span className={`shrink-0 w-1.5 h-1.5 rounded-full ${dotColors[status]}`} />
      {label}
    </motion.span>
  )
}
