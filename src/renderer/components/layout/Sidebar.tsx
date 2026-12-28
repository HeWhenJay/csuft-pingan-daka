import { CalendarCheck2, KeyRound, History, Settings2, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { motion } from 'framer-motion'

const navItems = [
  { route: '/checkin', icon: CalendarCheck2, label: '签到' },
  { route: '/openid', icon: KeyRound, label: 'OpenId' },
  { route: '/history', icon: History, label: '历史' },
  { route: '/settings', icon: Settings2, label: '设置' },
]

interface SidebarProps {
  currentRoute: string
  collapsed: boolean
  onNavigate: (route: string) => void
  onToggle: () => void
}

export default function Sidebar({ currentRoute, collapsed, onNavigate, onToggle }: SidebarProps) {
  const Toggle = collapsed ? PanelLeftOpen : PanelLeftClose
  const platform = window.electronAPI?.platform
  return (
    <aside className="app-sidebar" data-collapsed={collapsed} data-platform={platform} aria-label="主导航">
      <div className="wordmark titlebar-drag" aria-hidden={collapsed}>
        <strong>平安打卡</strong>
        <span>CSUFT Safe Checkin</span>
      </div>
      <nav>
        {navItems.map(({ route, icon: Icon, label }) => {
          const active = currentRoute === route
          return (
            <button
              key={route}
              onClick={() => onNavigate(route)}
              aria-label={label}
              aria-current={active ? 'page' : undefined}
              title={collapsed ? label : undefined}
              className="side-link"
            >
              {active && <motion.span className="side-marker" layoutId="nav-marker"
                transition={{ type: 'spring', stiffness: 490, damping: 37 }} />}
              <Icon size={19} strokeWidth={1.8} aria-hidden />
              <span className="side-label">{label}</span>
            </button>
          )
        })}
      </nav>
      <button
        onClick={onToggle}
        aria-label={collapsed ? '展开侧边栏' : '收起侧边栏'}
        aria-expanded={!collapsed}
        className="side-link side-fold"
        title={collapsed ? '展开侧边栏' : undefined}
      >
        <Toggle size={18} strokeWidth={1.8} aria-hidden />
        <span className="side-label">收起侧栏</span>
      </button>
    </aside>
  )
}
