import { landscape } from '../shared/landscape'
import {
  AlarmClock, ArrowRight, CalendarDays, CheckCircle2, ChevronRight, Clock3,
  History, Layers, LoaderCircle, UserRound, UserRoundPlus,
} from 'lucide-react'
import { maskOpenId, maskUserName } from '../core/privacy'
import type { CheckInHistoryEntry } from '../api/types'
import type { StoredAccount } from '../storage/localStore'
import type { AppTab, CheckInfo, SignWindowKind } from './appTypes'

interface Props {
  selectedAccount: StoredAccount | null
  accountCount: number
  batchSelectedCount: number
  beijingTime: string
  checkInfo: CheckInfo | null
  signWindow: SignWindowKind
  history: CheckInHistoryEntry[]
  isRunning: boolean
  progressTab: 'checkin' | 'batch' | null
  statusMessage: string
  onNavigate: (tab: AppTab) => void
  onShowHistory: () => void
}

function getStatusCopy(
  selectedAccount: StoredAccount | null,
  checkInfo: CheckInfo | null,
  signWindow: SignWindowKind,
  isRunning: boolean,
  statusMessage: string,
) {
  if (!selectedAccount) {
    return {
      eyebrow: '开始使用',
      title: '先添加账号',
      description: '添加后可查签到状态，账号仅保存在本机。',
      action: '管理账号',
      target: 'profile' as const,
      tone: 'neutral',
    }
  }
  if (isRunning) {
    return {
      eyebrow: '正在处理',
      title: '请保持应用打开',
      description: statusMessage || '签到流程正在运行，可以切换模块查看其他信息。',
      action: '查看进度',
      target: 'checkin' as const,
      tone: 'processing',
    }
  }
  if (!checkInfo || checkInfo.accountId !== selectedAccount.id) {
    return {
      eyebrow: '今日签到',
      title: '先检查状态',
      description: '查看今日任务和时段，检查不会提交签到。',
      action: '去检查状态',
      target: 'checkin' as const,
      tone: 'neutral',
    }
  }
  if (checkInfo.signStatus === 0) {
    return {
      eyebrow: '今日状态',
      title: '本次已签到',
      description: checkInfo.signStatusName || '无需重复提交签到。',
      action: '查看详情',
      target: 'checkin' as const,
      tone: 'success',
    }
  }
  if (checkInfo.isLeave) {
    return {
      eyebrow: '今日状态',
      title: '已请假，无需签到',
      description: checkInfo.signStatusName || '当前处于请假状态，无需提交签到。',
      action: '查看详情',
      target: 'checkin' as const,
      tone: 'success',
    }
  }
  if (checkInfo.signStatus === 3 && signWindow !== 'closed') {
    return {
      eyebrow: signWindow === 'late' ? '补签时段' : '可签到',
      title: signWindow === 'late' ? '现在可补签' : '现在可签到',
      description: checkInfo.taskName || '当前账号已通过状态检查。',
      action: '去签到',
      target: 'checkin' as const,
      tone: signWindow === 'late' ? 'warning' : 'success',
    }
  }
  return {
    eyebrow: '当前状态',
    title: '暂不可签到',
    description: checkInfo.signStatusName || '请在签到页查看任务与时间窗口。',
    action: '查看详情',
    target: 'checkin' as const,
    tone: 'neutral',
  }
}

function historyStatus(entry: CheckInHistoryEntry | undefined): string {
  if (!entry) return '暂无记录'
  if (entry.status === 'success') return '签到成功'
  if (entry.status === 'late_success') return '补签成功'
  if (entry.status === 'already_signed') return '已签到'
  if (entry.status === 'leave') return '已请假'
  if (entry.status === 'cancelled') return '已取消'
  return entry.status === 'no_task' ? '无任务' : '处理失败'
}

const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric', weekday: 'long',
})

function ClockFace({ time }: { time: string }) {
  if (!time) return null
  const [hours, minutes, seconds] = time.split(':').map(Number)
  const minute = minutes + seconds / 60
  return (
    <div className="clock" aria-hidden="true">
      <div className="clock-face">
        <span className="clock-ticks" />
        <b>12</b><b>3</b><b>6</b><b>9</b>
        <i className="clock-hand hour-hand" style={{ transform: `rotate(${(hours % 12 + minute / 60) * 30}deg)` }} />
        <i className="clock-hand minute-hand" style={{ transform: `rotate(${minute * 6}deg)` }} />
        <i
          className="clock-hand second-hand"
          style={{ transform: `rotate(${seconds * 6}deg)`, transitionDuration: seconds === 0 ? '0ms' : undefined }}
        />
      </div>
    </div>
  )
}

export default function HomeDashboard({
  selectedAccount,
  accountCount,
  batchSelectedCount,
  beijingTime,
  checkInfo,
  signWindow,
  history,
  isRunning,
  progressTab,
  statusMessage,
  onNavigate,
  onShowHistory,
}: Props) {
  const summary = getStatusCopy(
    selectedAccount,
    checkInfo,
    signWindow,
    isRunning,
    statusMessage,
  )
  const { period, backgroundImage } = landscape(Number(beijingTime.slice(0, 2)), 'mobile')
  const latestHistory = history[0]
  const accountLabel = selectedAccount
    ? selectedAccount.nickname
      ? maskUserName(selectedAccount.nickname)
      : maskOpenId(selectedAccount.openId)
    : '尚未选择'

  const activeInfo = checkInfo?.accountId === selectedAccount?.id ? checkInfo : null
  const StatusIcon = !selectedAccount ? UserRoundPlus : isRunning ? LoaderCircle
    : activeInfo?.signStatus === 0 || activeInfo?.isLeave ? CheckCircle2 : CalendarDays

  return (
    <div className="screen-stack home">
      <header className="screen-header">
        <div>
          <h1 className="wordmark">平安打卡</h1>
          <p className="screen-subtitle">{dateFormat.format(new Date())}</p>
        </div>
        <div className="digital-time">
          <span><Clock3 size={14} aria-hidden="true" />北京时间</span>
          <time>{beijingTime || '--:--:--'}</time>
        </div>
      </header>

      <section className={`hero-status hero-status--${summary.tone}`} data-period={period}>
        <div className="scenery" aria-hidden="true" style={{ backgroundImage }} />
        <div className="light-trail" aria-hidden="true" />
        <ClockFace time={beijingTime} />
        <div className="hero-copy" key={summary.title}>
          <p className="hero-label"><StatusIcon size={17} aria-hidden="true" />{summary.eyebrow}</p>
          <h2>{summary.title}</h2>
          <p className="hero-description">{summary.description}</p>
          <button type="button" className="hero-action" onClick={() => onNavigate(progressTab ?? summary.target)}>
            {summary.action}<ArrowRight size={17} aria-hidden="true" />
          </button>
        </div>
      </section>

      <section className="home-bento" aria-label="当前概览">
        <button className="overview" type="button" onClick={() => onNavigate('profile')}>
          <span className="overview-title"><UserRound size={17} aria-hidden="true" />当前账号</span>
          <strong>{accountLabel}</strong>
          <small>{accountCount} 个本地账号</small>
        </button>
        <button className="overview" type="button" onClick={() => onNavigate('checkin')}>
          <span className="overview-title"><AlarmClock size={18} aria-hidden="true" />签到窗口</span>
          <strong>
            {!activeInfo ? '等待检查' : signWindow === 'normal'
              ? '正常签到' : signWindow === 'late' ? '补签时段' : '暂不可签到'}
          </strong>
          <small>{activeInfo?.taskName || '尚未获取任务'}</small>
        </button>
      </section>

      {activeInfo && (
        <section className="surface-card home-task-card">
          <div className="section-heading">
            <div>
              <p className="section-kicker">当前任务</p>
              <h2>{activeInfo.taskName}</h2>
            </div>
            <span className="status-pill">{activeInfo.signStatusName}</span>
          </div>
          <p>常规 {activeInfo.signStartTime} - {activeInfo.signEndTime}，补签至 23:30</p>
        </section>
      )}

      <section className="surface-card shortcuts" aria-label="快捷操作">
        <button type="button" onClick={() => onNavigate('batch')}>
          <span className="tile-icon"><Layers size={20} aria-hidden="true" /></span>
          <strong>批量签到</strong>
          <small>{batchSelectedCount} 个已选</small>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
        <button type="button" onClick={onShowHistory} aria-label="查看记录">
          <span className="tile-icon"><History size={20} aria-hidden="true" /></span>
          <span className="recent-task">
            <strong>最近记录</strong>
            {latestHistory?.taskName && <small>{latestHistory.taskName}</small>}
          </span>
          <small>{historyStatus(latestHistory)}</small>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </section>
    </div>
  )
}
