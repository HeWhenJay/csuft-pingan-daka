import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { Radio, SquarePen, UsersRound } from 'lucide-react'
import GlassPanel from '../layout/GlassPanel'
import OpenIdInput from './OpenIdInput'
import OpenIdList from './OpenIdList'
import CaptureGuide from './CaptureGuide'

const api = window.electronAPI

type Tab = 'capture' | 'input' | 'list'

export default function OpenIdModule() {
  const [activeTab, setActiveTab] = useState<Tab>('capture')
  const [refreshKey, setRefreshKey] = useState(0)
  const [defaultTabResolved, setDefaultTabResolved] = useState(false)

  useEffect(() => {
    // 如果已有保存的 OpenId，默认显示列表；否则显示抓取
    api?.openId.list().then((list) => {
      if (list && list.length > 0) {
        setActiveTab('list')
      }
      setDefaultTabResolved(true)
    })
  }, [])

  const tabs: { key: Tab; label: string; Icon: typeof Radio }[] = [
    { key: 'capture', label: '自动抓取', Icon: Radio },
    { key: 'input', label: '手动输入', Icon: SquarePen },
    { key: 'list', label: '已保存', Icon: UsersRound },
  ]

  const handleSaved = () => {
    setRefreshKey((k) => k + 1)
    setActiveTab('list')
  }

  if (!defaultTabResolved) {
    return (
      <GlassPanel title="OpenId 管理" subtitle="正在加载账号...">
        <div className="py-8 text-center text-sm text-white/30">加载中...</div>
      </GlassPanel>
    )
  }

  return (
    <div className="page-stack">
      <header className="page-title">
        <h1>OpenId 管理</h1>
        <div role="group" aria-label="管理方式" className="segmented-control">
          {tabs.map(({ key, label, Icon }) => (
            <button key={key} onClick={() => setActiveTab(key)}
              className="segmented-control__item" aria-pressed={activeTab === key}>
              {activeTab === key && (
                <motion.div layoutId="openid-tab" className="segment-marker"
                  transition={{ type: 'spring', stiffness: 510, damping: 38 }} />
              )}
              <Icon size={15} aria-hidden />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </header>
      <section className="surface-panel account-panel" key={activeTab} aria-label={tabs.find(tab => tab.key === activeTab)?.label}>
        {activeTab === 'capture' && <CaptureGuide onCaptured={handleSaved} />}
        {activeTab === 'input' && <OpenIdInput onSaved={handleSaved} />}
        {activeTab === 'list' && <OpenIdList key={refreshKey} />}
      </section>
    </div>
  )
}
