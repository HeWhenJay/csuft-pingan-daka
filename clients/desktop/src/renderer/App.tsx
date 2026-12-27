import { useLayoutEffect, useRef, useState } from 'react'
import { Routes, Route, useLocation, useNavigate } from 'react-router-dom'
import { MotionConfig } from 'framer-motion'
import Sidebar from './components/layout/Sidebar'
import TitleBar from './components/layout/TitleBar'
import ErrorBoundary from './components/common/ErrorBoundary'
import OpenIdModule from './components/openid/OpenIdModule'
import CheckInModule from './components/checkin/CheckInModule'
import HistoryModule from './components/checkin/HistoryModule'
import SettingsPanel from './components/settings/SettingsPanel'

const pages = [
  { path: '/openid', name: 'OpenId', Page: OpenIdModule },
  { path: '/history', name: '历史', Page: HistoryModule },
  { path: '/settings', name: '设置', Page: SettingsPanel },
]

export default function App() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [collapsed, setCollapsed] = useState(false)
  const [checkingIn, setCheckingIn] = useState(false)
  const home = pathname === '/' || pathname === '/checkin'
  const main = useRef<HTMLElement>(null)

  useLayoutEffect(() => {
    if (main.current) main.current.scrollTop = 0
  }, [pathname])

  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.2, ease: [0.2, 0.76, 0.24, 1] }}>
      <div className="desktop-shell">
        <Sidebar
          currentRoute={pathname === '/' ? '/checkin' : pathname}
          collapsed={collapsed}
          onToggle={() => setCollapsed(value => !value)}
          onNavigate={navigate}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <TitleBar />
          <main className="app-main" ref={main}>
            {/* Keep the cancel button, progress listener and selection alive during a run. */}
            {(home || checkingIn) && (
              <div className="page-frame" hidden={!home}>
                <ErrorBoundary moduleName="签到">
                  <CheckInModule isRunning={checkingIn} setIsRunning={setCheckingIn} />
                </ErrorBoundary>
              </div>
            )}
            {!home && (
              <div key={pathname} className="page-frame">
                <Routes>
                {pages.map(({ path, name, Page }) => (
                  <Route key={path} path={path} element={
                    <ErrorBoundary moduleName={name}><Page /></ErrorBoundary>
                  } />
                ))}
                </Routes>
              </div>
            )}
          </main>
        </div>
      </div>
    </MotionConfig>
  )
}
