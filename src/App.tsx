import { History, Layers, ShieldCheck, Smartphone } from 'lucide-react'
import { useState, useCallback, useRef, useEffect, useLayoutEffect, type ReactNode } from 'react'
import AccountManager from './ui/AccountManager'
import type { FlowStatus } from './ui/StatusPanel'
import HistoryList from './ui/HistoryList'
import BatchPanel from './ui/BatchPanel'
import type { BatchAccountResult } from './ui/BatchPanel'
import AppTabs from './ui/AppTabs'
import BatchAccountPicker from './ui/BatchAccountPicker'
import CheckinWorkspace from './ui/CheckinWorkspace'
import HomeDashboard from './ui/HomeDashboard'
import type { AppTab, CheckInfo, SignWindowKind } from './ui/appTypes'
import {
  getHistory,
  addHistory,
  clearHistory,
  getSettings,
  getSelectedAccount,
  getAccounts,
  updateAccountNickname,
  updateAccountStatus,
  runMigration,
} from './storage/localStore'
import type { StoredAccount } from './storage/localStore'
import { Capacitor } from '@capacitor/core'
import { runCheckInFlow, runStatusCheck } from './core/checkinFlow'
import { getTaskSignWindow } from './core/checkinWindow'
import { isLeaveRecordStatus } from './core/leaveStatus'
import type { FlowResult } from './core/checkinFlow'
import type { CheckInHistoryEntry } from './api/types'
import { maskOpenId, maskUserName } from './core/privacy'


function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

function resultToHistoryEntry(
  openId: string,
  result: FlowResult,
  accountLabel?: string,
): CheckInHistoryEntry {
  return {
    id: generateId(),
    timestamp: new Date().toISOString(),
    openId,
    taskName: result.taskName ?? '',
    status: result.status,
    message: result.message,
    userName: result.userName,
    accountNo: result.accountNo,
    schoolName: result.schoolName,
    signTime: result.signTime,
    accountLabel,
  }
}

export default function App() {
  // Run migration once
  const migrated = useRef(false)
  if (!migrated.current) {
    migrated.current = true
    runMigration()
  }

  const [selectedAccount, setSelectedAccount] = useState<StoredAccount | null>(
    getSelectedAccount,
  )
  const [flowStatus, setFlowStatus] = useState<FlowStatus>('idle')
  const [statusMessage, setStatusMessage] = useState('')
  const [logs, setLogs] = useState<string[]>([])
  const [history, setHistory] = useState<CheckInHistoryEntry[]>(getHistory)
  const [runningTab, setRunningTab] = useState<'checkin' | 'batch' | null>(null)
  const isRunning = runningTab !== null
  const [isCancelling, setIsCancelling] = useState(false)
  const [checkInfo, setCheckInfo] = useState<CheckInfo | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const batchAbortRef = useRef<AbortController | null>(null)
  const historyWrittenRef = useRef(false)

  // ---- batch state ----
  const [batchSelectedIds, setBatchSelectedIds] = useState<Set<string>>(new Set())
  const [batchResults, setBatchResults] = useState<Map<string, BatchAccountResult>>(new Map())
  const [activeTab, setActiveTab] = useState<AppTab>('home')
  const [tabDirection, setTabDirection] = useState<'forward' | 'backward'>('forward')

  // Realtime Beijing clock
  const [beijingTime, setBeijingTime] = useState('')
  useEffect(() => {
    const update = () => {
      setBeijingTime(
        new Date().toLocaleTimeString('zh-CN', {
          timeZone: 'Asia/Shanghai',
          hour12: false,
        }),
      )
    }
    update()
    const id = setInterval(update, 1000)
    return () => clearInterval(id)
  }, [])

  const signWindow = ((): SignWindowKind => {
    if (!checkInfo || !checkInfo.signDate) return 'closed'
    return getTaskSignWindow(
      checkInfo.signDate,
      checkInfo.signStartTime,
      checkInfo.signEndTime,
    )
  })()

  const alreadySigned = checkInfo !== null && checkInfo.signStatus === 0
  const isLeave = checkInfo !== null && Boolean(checkInfo.isLeave)
  const canSignIn =
    selectedAccount !== null &&
    checkInfo !== null &&
    checkInfo.accountId === selectedAccount.id &&
    !isLeave &&
    checkInfo.signStatus === 3 &&
    signWindow !== 'closed'

  const addLog = useCallback((message: string) => {
    setLogs(
      (prev) =>
        [
          ...prev,
          `[${new Date().toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai' })}] ${message}`,
        ],
    )
  }, [])

  const handleAccountsChanged = useCallback(() => {
    const prevId = selectedAccount?.id
    const next = getSelectedAccount()
    setSelectedAccount(next)
    if (next?.id !== prevId) {
      setCheckInfo(null)
      setStatusMessage('')
      setLogs([])
    }
    // Clean up stale batch selection and results
    const validIds = new Set(getAccounts().map((a) => a.id))
    setBatchSelectedIds((prev) => {
      let changed = false
      const nextSet = new Set(prev)
      for (const id of prev) {
        if (!validIds.has(id)) {
          nextSet.delete(id)
          changed = true
        }
      }
      return changed ? nextSet : prev
    })
    setBatchResults((prev) => {
      let changed = false
      const nextMap = new Map(prev)
      for (const id of prev.keys()) {
        if (!validIds.has(id)) {
          nextMap.delete(id)
          changed = true
        }
      }
      return changed ? nextMap : prev
    })
  }, [selectedAccount?.id])

  // ---- full check-in flow ----

  const handleCheckIn = useCallback(async () => {
    if (abortRef.current || batchAbortRef.current) return
    if (!selectedAccount) return
    if (!canSignIn) return
    setRunningTab('checkin')
    setIsCancelling(false)
    historyWrittenRef.current = false
    setLogs([])
    setFlowStatus('checking_window')
    setStatusMessage('')

    const controller = new AbortController()
    abortRef.current = controller

    const finishWithResult = (result: FlowResult) => {
      if (historyWrittenRef.current) return
      historyWrittenRef.current = true
      if (result.status === 'cancelled') {
        setFlowStatus('cancelled')
      } else if (
        result.status === 'success' ||
        result.status === 'late_success' ||
        result.status === 'already_signed' ||
        result.status === 'leave'
      ) {
        setFlowStatus('done')
      } else {
        setFlowStatus('error')
      }
      setStatusMessage(result.message)
      addHistory(
        resultToHistoryEntry(
          selectedAccount.openId,
          result,
          selectedAccount.nickname || undefined,
        ),
      )
    }

    try {
      await runCheckInFlow(
        selectedAccount.openId,
        {
          onLog: (msg) => {
            if (controller.signal.aborted) return
            addLog(msg)
            if (msg.includes('登录')) setFlowStatus('logging_in')
            if (msg.includes('任务信息')) setFlowStatus('fetching_tasks')
            if (msg.includes('签到状态')) setFlowStatus('checking_status')
            if (msg.includes('提交签到')) setFlowStatus('submitting')
          },
          onWait: () => {},
          onSignInResult: (result) => {
            if (controller.signal.aborted) return
            // Update account nickname from login response
            const name = result.userName || result.accountNo
            if (name) {
              updateAccountNickname(selectedAccount.id, name)
            }
          },
          onTaskInfos: () => {},
          onTaskDetail: () => {},
          onRecordStatus: () => {},
          onSignRecordResult: () => {},
          onDone: (result) => {
            if (controller.signal.aborted) return
            finishWithResult(result)
          },
          onError: (result) => {
            if (result.status !== 'cancelled' && controller.signal.aborted) return
            finishWithResult(result)
          },
        },
        getSettings(),
        controller.signal,
      )
    } catch (err) {
      if (controller.signal.aborted) {
        finishWithResult({
          status: 'cancelled',
          message: '签到已取消。',
        })
        return
      }
      const msg = err instanceof Error ? err.message : String(err)
      setFlowStatus('error')
      setStatusMessage(msg)
      addLog(`错误: ${msg}`)
      if (!historyWrittenRef.current) {
        historyWrittenRef.current = true
        addHistory({
          id: generateId(),
          timestamp: new Date().toISOString(),
          openId: selectedAccount.openId,
          taskName: '',
          status: 'failed',
          message: msg,
          accountLabel: selectedAccount.nickname || undefined,
        })
      }
    } finally {
      setRunningTab(null)
      setIsCancelling(false)
      abortRef.current = null
      setHistory(getHistory())
    }
  }, [selectedAccount, addLog, canSignIn])

  // ---- status check only (no signRecord) ----

  const handleStatusCheck = useCallback(async () => {
    if (abortRef.current || batchAbortRef.current) return
    if (!selectedAccount) return
    setRunningTab('checkin')
    setIsCancelling(false)
    setLogs([])
    setCheckInfo(null)
    setFlowStatus('logging_in')
    setStatusMessage('仅检查登录、任务、状态，不提交签到')

    const controller = new AbortController()
    abortRef.current = controller

    try {
      await runStatusCheck(
        selectedAccount.openId,
        {
          onLog: (msg) => {
            if (controller.signal.aborted) return
            addLog(msg)
            if (msg.includes('登录')) setFlowStatus('logging_in')
            if (msg.includes('任务列表')) setFlowStatus('fetching_tasks')
            if (msg.includes('签到状态')) setFlowStatus('checking_status')
          },
          onDone: (info) => {
            if (controller.signal.aborted) return
            setFlowStatus('done')
            const platform = (() => {
              try {
                const p = Capacitor.getPlatform()
                if (p === 'ios') return 'iOS 原生'
                if (p === 'android') return 'Android 原生'
                return 'Web'
              } catch {
                return 'Web'
              }
            })()
            setStatusMessage(`[${platform}] ${info.message}`)
            if (info.authInfo) {
              const name = info.authInfo.userName || info.authInfo.accountNo
              if (name) {
                updateAccountNickname(selectedAccount.id, name)
              }
            }
            if (info.taskDetail) {
              const signStatus = info.recordStatus?.signStatus ?? -1
              const signStatusName = info.recordStatus?.signStatusName ?? '未知'
              const leave = isLeaveRecordStatus(info.recordStatus, info.taskDetail)
              setCheckInfo({
                taskName: info.taskDetail.taskName,
                signDate: info.recordStatus?.signDate ?? '',
                signStartTime: info.taskDetail.signStartTime,
                signEndTime: info.taskDetail.signEndTime,
                signStatus,
                signStatusName,
                isLeave: leave,
                platform,
                accountId: selectedAccount.id,
              })
              updateAccountStatus(
                selectedAccount.id,
                signStatusName,
                info.taskDetail.taskName,
              )
              // Refresh account list so status shows in UI
              setSelectedAccount(getSelectedAccount())
            }
          },
          onError: (msg) => {
            if (controller.signal.aborted) return
            setFlowStatus('error')
            setStatusMessage(msg)
          },
        },
        controller.signal,
      )
    } catch (err) {
      if (controller.signal.aborted) return
      setFlowStatus('error')
      const msg = err instanceof Error ? err.message : String(err)
      setStatusMessage(msg)
      addLog(`错误: ${msg}`)
    } finally {
      setRunningTab(null)
      setIsCancelling(false)
      abortRef.current = null
    }
  }, [selectedAccount, addLog])

  // ---- batch status check ----

  const handleBatchStatusCheck = useCallback(async () => {
    if (abortRef.current || batchAbortRef.current) return
    if (batchSelectedIds.size === 0) return
    setRunningTab('batch')
    setIsCancelling(false)
    setLogs([])
    setFlowStatus('logging_in')
    setStatusMessage('批量连通性检查中...')

    const controller = new AbortController()
    batchAbortRef.current = controller
    const accounts = getAccounts()
    const results = new Map<string, BatchAccountResult>()

    for (const id of batchSelectedIds) {
      if (controller.signal.aborted) break
      const acc = accounts.find((a) => a.id === id)
      if (!acc) continue
      const label = acc.nickname
        ? maskUserName(acc.nickname)
        : maskOpenId(acc.openId)

      addLog(`[${label}] 开始连通性检查...`)

      results.set(id, {
        accountId: id,
        checkStatus: 'checking',
        signStatus: 'idle',
      })
      setBatchResults(new Map(results))

      try {
        await runStatusCheck(
          acc.openId,
          {
            onLog: (msg) => {
              if (controller.signal.aborted) return
              addLog(`[${label}] ${msg}`)
            },
            onDone: (info) => {
              if (controller.signal.aborted) return
              if (info.authInfo) {
                const name = info.authInfo.userName || info.authInfo.accountNo
                if (name) {
                  updateAccountNickname(acc.id, name)
                }
              }
              if (info.taskDetail && info.recordStatus) {
                const ss = info.recordStatus.signStatus ?? -1
                const ssName = info.recordStatus.signStatusName ?? '未知'
                const sd = info.recordStatus.signDate ?? ''
                updateAccountStatus(acc.id, ssName, info.taskDetail.taskName)

                let checkStatus: BatchAccountResult['checkStatus']
                if (ss === 0) {
                  checkStatus = 'already_signed'
                } else if (isLeaveRecordStatus(info.recordStatus, info.taskDetail)) {
                  checkStatus = 'leave'
                } else if (ss === 3) {
                  const win = getTaskSignWindow(
                    sd,
                    info.taskDetail.signStartTime,
                    info.taskDetail.signEndTime,
                  )
                  checkStatus = win === 'closed' ? 'closed' : 'ready'
                } else {
                  checkStatus = 'closed'
                }

                results.set(id, {
                  accountId: id,
                  checkStatus,
                  signStatus: 'idle',
                  taskName: info.taskDetail.taskName,
                  signDate: sd,
                  signStartTime: info.taskDetail.signStartTime,
                  signEndTime: info.taskDetail.signEndTime,
                  signStatusName: ssName,
                  signStatusCode: ss,
                  message: info.message,
                })
              } else {
                results.set(id, {
                  accountId: id,
                  checkStatus: 'failed',
                  signStatus: 'idle',
                  message: info.message || '无任务数据',
                })
              }
            },
            onError: (msg) => {
              if (controller.signal.aborted) return
              addLog(`[${label}] 检查失败: ${msg}`)
              results.set(id, {
                accountId: id,
                checkStatus: 'failed',
                signStatus: 'idle',
                message: msg,
              })
            },
          },
          controller.signal,
        )
      } catch (err) {
        if (controller.signal.aborted) break
        const msg = err instanceof Error ? err.message : String(err)
        addLog(`[${label}] 异常: ${msg}`)
        results.set(id, {
          accountId: id,
          checkStatus: 'failed',
          signStatus: 'idle',
          message: msg,
        })
      }

      setBatchResults(new Map(results))
    }

    if (controller.signal.aborted) {
      setFlowStatus('cancelled')
      setStatusMessage('批量检查已取消。')
    } else {
      setFlowStatus('done')
      setStatusMessage('批量连通性检查完成。')
    }
    setRunningTab(null)
    setIsCancelling(false)
    batchAbortRef.current = null
  }, [batchSelectedIds, addLog])

  // ---- batch sign-in ----

  const handleBatchSignIn = useCallback(async () => {
    if (abortRef.current || batchAbortRef.current) return
    if (batchSelectedIds.size === 0) return
    const controller = new AbortController()
    batchAbortRef.current = controller
    setRunningTab('batch')
    setIsCancelling(false)
    setLogs([])
    setFlowStatus('submitting')
    setStatusMessage('批量签到中...')

    const accounts = getAccounts()
    const results = new Map(batchResults)

    for (const id of batchSelectedIds) {
      if (controller.signal.aborted) break
      const current = results.get(id)
      if (!current || current.checkStatus !== 'ready') {
        if (current) {
          results.set(id, { ...current, signStatus: 'skipped' })
          setBatchResults(new Map(results))
        }
        continue
      }

      const acc = accounts.find((a) => a.id === id)
      if (!acc) continue
      const label = acc.nickname
        ? maskUserName(acc.nickname)
        : maskOpenId(acc.openId)

      // Re-validate at execution time
      if (current.signStatusCode !== 3) {
        addLog(`[${label}] 签到状态异常(signStatus=${current.signStatusCode})，跳过。`)
        results.set(id, { ...current, signStatus: 'skipped', message: '签到状态异常' })
        setBatchResults(new Map(results))
        continue
      }
      const win = getTaskSignWindow(
        current.signDate ?? '',
        current.signStartTime ?? '21:00:00',
        current.signEndTime ?? '22:30:00',
      )
      if (win === 'closed') {
        addLog(`[${label}] 当前不在可签到或补签时间内，跳过。`)
        results.set(id, { ...current, signStatus: 'skipped', message: '当前不在可签到或补签时间内' })
        setBatchResults(new Map(results))
        continue
      }

      results.set(id, { ...current, signStatus: 'running' })
      setBatchResults(new Map(results))

      let signWritten = false
      try {
        await runCheckInFlow(
          acc.openId,
          {
            onLog: (msg) => {
              if (controller.signal.aborted) return
              addLog(`[${label}] ${msg}`)
              if (msg.includes('登录')) setFlowStatus('logging_in')
              if (msg.includes('任务信息')) setFlowStatus('fetching_tasks')
              if (msg.includes('签到状态')) setFlowStatus('checking_status')
              if (msg.includes('提交签到')) setFlowStatus('submitting')
            },
            onWait: () => {},
            onSignInResult: (result) => {
              const name = result.userName || result.accountNo
              if (name) {
                updateAccountNickname(acc.id, name)
              }
            },
            onTaskInfos: () => {},
            onTaskDetail: () => {},
            onRecordStatus: () => {},
            onSignRecordResult: () => {},
            onDone: (result) => {
              if (controller.signal.aborted) return
              signWritten = true
              const signStatus: BatchAccountResult['signStatus'] =
                result.status === 'late_success' ? 'late_success'
                : result.status === 'already_signed' || result.status === 'leave' ? 'skipped'
                : 'success'
              // If already_signed or leave, update checkStatus too
              const checkStatus =
                result.status === 'already_signed'
                  ? 'already_signed' as const
                  : result.status === 'leave'
                    ? 'leave' as const
                    : current.checkStatus
              results.set(id, { ...current, checkStatus, signStatus })
              setBatchResults(new Map(results))
              addHistory(
                resultToHistoryEntry(
                  acc.openId,
                  result,
                  acc.nickname || undefined,
                ),
              )
            },
            onError: (result) => {
              if (result.status !== 'cancelled' && controller.signal.aborted) return
              signWritten = true
              results.set(id, {
                ...current,
                signStatus: result.status === 'cancelled' ? 'cancelled' : 'failed',
                message: result.message,
              })
              setBatchResults(new Map(results))
              addHistory(
                resultToHistoryEntry(
                  acc.openId,
                  result,
                  acc.nickname || undefined,
                ),
              )
            },
          },
          getSettings(),
          controller.signal,
        )
      } catch (err) {
        if (controller.signal.aborted) break
        const msg = err instanceof Error ? err.message : String(err)
        addLog(`[${label}] 异常: ${msg}`)
        results.set(id, { ...current, signStatus: 'failed', message: msg })
        setBatchResults(new Map(results))
        if (!signWritten) {
          addHistory({
            id: generateId(),
            timestamp: new Date().toISOString(),
            openId: acc.openId,
            taskName: current.taskName ?? '',
            status: 'failed',
            message: msg,
            accountLabel: acc.nickname || undefined,
          })
        }
      }
    }

    if (controller.signal.aborted) {
      for (const id of batchSelectedIds) {
        const r = results.get(id)
        if (r && r.signStatus === 'idle') {
          results.set(id, { ...r, signStatus: 'cancelled' })
        }
      }
      setFlowStatus('cancelled')
      setStatusMessage('批量签到已取消。')
    } else {
      setFlowStatus('done')
      setStatusMessage('批量签到完成。')
    }
    setRunningTab(null)
    setIsCancelling(false)
    batchAbortRef.current = null
    setHistory(getHistory())
  }, [batchSelectedIds, batchResults, addLog])

  const handleBatchSelectionChange = useCallback((ids: Set<string>) => {
    setBatchSelectedIds(ids)
  }, [])

  const handleCancel = useCallback(() => {
    setIsCancelling(true)
    abortRef.current?.abort()
    batchAbortRef.current?.abort()
    setFlowStatus('cancelled')
    setStatusMessage('已取消，等待当前请求结束...')
    addLog('操作已取消。')
  }, [addLog])

  const handleClearHistory = useCallback(() => {
    clearHistory()
    setHistory([])
  }, [])

  const accounts = getAccounts()

  const showHistory = useRef(false)
  const historyHeading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    if (activeTab === 'profile' && showHistory.current) {
      historyHeading.current?.focus({ preventScroll: true })
      historyHeading.current?.scrollIntoView?.({ block: 'start' })
    }
    showHistory.current = false
  }, [activeTab])

  const handleTabChange = useCallback((nextTab: AppTab) => {
    const order: AppTab[] = ['home', 'checkin', 'batch', 'profile']
    setTabDirection(order.indexOf(nextTab) >= order.indexOf(activeTab) ? 'forward' : 'backward')
    setActiveTab(nextTab)
  }, [activeTab])

  const taskLabel = runningTab === 'batch' ? '批量操作' : '单人操作'
  let content: ReactNode
  if (activeTab === 'home') {
    content = (
      <HomeDashboard
        selectedAccount={selectedAccount}
        accountCount={accounts.length}
        batchSelectedCount={batchSelectedIds.size}
        beijingTime={beijingTime}
        checkInfo={checkInfo}
        signWindow={signWindow}
        history={history}
        isRunning={isRunning}
        progressTab={runningTab}
        statusMessage={statusMessage}
        onNavigate={handleTabChange}
        onShowHistory={() => {
          showHistory.current = true
          handleTabChange('profile')
        }}
      />
    )
  } else if (runningTab && activeTab !== runningTab && activeTab !== 'profile') {
    content = (
      <div className="screen-stack">
        <header className="screen-header screen-header--simple">
          <div>
            <h1 className="wordmark">平安打卡</h1>
            <h2 className="screen-title">{activeTab === 'batch' ? '批量' : '签到'}</h2>
          </div>
        </header>
        <section className="checkin-focus-card">
          <h2>{isCancelling ? '正在取消' : '正在执行'}{taskLabel}</h2>
          <p>当前操作结束后，即可在这里开始新任务。</p>
          <button type="button" className="primary-button" onClick={() => handleTabChange(runningTab)}>
            查看进度
          </button>
        </section>
      </div>
    )
  } else if (activeTab === 'checkin') {
    content = (
      <CheckinWorkspace
        selectedAccount={selectedAccount}
        checkInfo={checkInfo}
        signWindow={signWindow}
        alreadySigned={alreadySigned}
        canSignIn={canSignIn}
        isRunning={isRunning}
        isCancelling={isCancelling}
        flowStatus={flowStatus}
        statusMessage={statusMessage}
        logs={logs}
        onStatusCheck={handleStatusCheck}
        onCheckIn={handleCheckIn}
        onCancel={handleCancel}
        onManageAccounts={() => handleTabChange('profile')}
      />
    )
  } else if (activeTab === 'batch') {
    content = (
      <div className="screen-stack">
        <header className="screen-header screen-header--simple">
          <div>
            <h1 className="wordmark">平安打卡</h1>
            <h2 className="screen-title">批量</h2>
          </div>
          <span className="header-state"><Layers size={16} aria-hidden="true" />顺序执行</span>
        </header>
        <BatchAccountPicker
          accounts={accounts}
          selectedIds={batchSelectedIds}
          disabled={isRunning}
          onChange={handleBatchSelectionChange}
          onManageAccounts={() => handleTabChange('profile')}
        />
        {batchSelectedIds.size > 0 ? (
          <BatchPanel
            accounts={accounts}
            batchSelectedIds={batchSelectedIds}
            batchResults={batchResults}
            isRunning={isRunning}
            isCancelling={isCancelling}
            onBatchCheck={handleBatchStatusCheck}
            onBatchSignIn={handleBatchSignIn}
            onCancel={handleCancel}
          />
        ) : (
          <section className="batch-guide" aria-label="批量操作步骤">
            <h2>批量操作步骤</h2>
            <ol>
              <li>
                <span>1</span>
                <div><strong>选择账号并检查状态</strong><p>检查任务和时段，不会提交签到。</p></div>
              </li>
              <li>
                <span>2</span>
                <div><strong>确认后批量签到</strong><p>仅处理当前可以签到或补签的账号。</p></div>
              </li>
            </ol>
          </section>
        )}
      </div>
    )
  } else {
    content = (
      <div className="screen-stack">
        <header className="screen-header screen-header--simple">
          <div>
            <h1 className="wordmark">平安打卡</h1>
            <h2 className="screen-title">我的</h2>
          </div>
          <span className="header-state"><Smartphone size={16} aria-hidden="true" />本地数据</span>
        </header>
        <section className="surface-card profile-account-card">
          <AccountManager
            selectedAccount={selectedAccount}
            onAccountsChanged={handleAccountsChanged}
            disabled={isRunning}
          />
        </section>
        <section className="surface-card profile-history-card">
          <h2 className="icon-heading" ref={historyHeading} tabIndex={-1}><History size={19} aria-hidden="true" />签到记录</h2>
          <HistoryList history={history} onClear={handleClearHistory} />
        </section>
        <section className="privacy-note">
          <ShieldCheck size={18} aria-hidden="true" />
          <p>账号和签到记录仅保存在当前设备，页面默认隐藏完整 OpenId。</p>
        </section>
      </div>
    )
  }

  return (
    <div className="app-shell" data-running={isRunning}>
      <main className="app-main" key={activeTab}>
        <div
          id={`panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`tab-${activeTab}`}
          tabIndex={0}
          className={`screen-transition screen-transition--${tabDirection}`}
        >
          {content}
        </div>
      </main>
      {runningTab && activeTab !== runningTab && (
        <aside className="running-banner" aria-live="polite">
          {activeTab === 'profile' ? (
            <button
              type="button"
              style={{ background: 'transparent', color: 'inherit', paddingInline: 0, boxShadow: 'none' }}
              onClick={() => handleTabChange(runningTab)}
            >
              查看{runningTab === 'batch' ? '批量' : '签到'}进度
            </button>
          ) : (
            <span>{taskLabel}{isCancelling ? '正在取消' : '进行中'}</span>
          )}
          <button type="button" onClick={handleCancel} disabled={isCancelling}>
            {isCancelling ? '取消中…' : runningTab === 'batch' ? '取消批量操作' : '取消当前操作'}
          </button>
        </aside>
      )}
      <AppTabs activeTab={activeTab} onChange={handleTabChange} />
    </div>
  )
}
