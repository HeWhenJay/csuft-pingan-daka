import type { ReactNode } from 'react'

interface GlassPanelProps {
  children: ReactNode
  className?: string
  title?: string
  subtitle?: string
  accent?: 'default' | 'blue' | 'green' | 'red'
  headerRight?: ReactNode
  noPadding?: boolean
}

export default function GlassPanel({
  children, className = '', title, subtitle, accent = 'default', headerRight, noPadding = false,
}: GlassPanelProps) {
  return (
    <section className={`surface-panel ${className}`} data-accent={accent}>
      {(title || subtitle || headerRight) && (
        <header className="panel-heading">
          <div className="min-w-0">
            {title && <h2>{title}</h2>}
            {subtitle && <p>{subtitle}</p>}
          </div>
          {headerRight}
        </header>
      )}
      <div className={noPadding ? '' : 'panel-body'}>{children}</div>
    </section>
  )
}
