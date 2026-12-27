import { CircleCheckBig, House, Layers, UserRound } from 'lucide-react'
import type { KeyboardEvent } from 'react'
import type { AppTab } from './appTypes'

interface Props {
  activeTab: AppTab
  onChange: (tab: AppTab) => void
}

const tabs = [
  { id: 'home', label: '首页', Icon: House },
  { id: 'checkin', label: '签到', Icon: CircleCheckBig },
  { id: 'batch', label: '批量', Icon: Layers },
  { id: 'profile', label: '我的', Icon: UserRound },
] as const

export default function AppTabs({ activeTab, onChange }: Props) {
  const index = tabs.findIndex(({ id }) => id === activeTab)

  function navigate(event: KeyboardEvent<HTMLElement>) {
    let next: number
    switch (event.key) {
      case 'ArrowLeft': next = (index + tabs.length - 1) % tabs.length; break
      case 'ArrowRight': next = (index + 1) % tabs.length; break
      case 'Home': next = 0; break
      case 'End': next = tabs.length - 1; break
      default: return
    }
    event.preventDefault()
    const { id } = tabs[next]
    onChange(id)
    document.getElementById(`tab-${id}`)?.focus()
  }

  return (
    <nav className="app-tabs" aria-label="主导航" role="tablist" onKeyDown={navigate}>
      <span className="tab-marker" aria-hidden="true" style={{ transform: `translateX(${index * 100}%)` }} />
      {tabs.map(({ id, label, Icon }) => (
        <button
          key={id}
          id={`tab-${id}`}
          type="button"
          role="tab"
          tabIndex={activeTab === id ? 0 : -1}
          aria-selected={activeTab === id}
          aria-controls={`panel-${id}`}
          className="app-tab"
          onClick={() => onChange(id)}
        >
          <Icon size={22} aria-hidden="true" />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  )
}
