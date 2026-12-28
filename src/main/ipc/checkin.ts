import { ipcMain, BrowserWindow, Notification } from 'electron'
import { EventEmitter } from 'node:events'
import { IPC, CheckInProgressEvent } from '../../shared/ipc-channels'
import { runCheckIn, CheckInEvents } from '../services/checkin-engine'
import { addHistory, getSettings } from '../services/persistence'
import { getIconPath } from '../services/app-icon'
import type { CheckInHistory, CheckInResult } from '../../shared/types'

let currentAbortController: AbortController | null = null

export function registerCheckInIpc(getWindow: () => BrowserWindow | null): void {
  ipcMain.handle(IPC.CHECKIN_EXECUTE, async (_event, openIds: string[]) => {
    if (currentAbortController) {
      return { success: false, message: '已有签到任务正在执行中。' }
    }

    const win = getWindow()
    if (!win) return { success: false, message: '窗口未就绪。' }

    currentAbortController = new AbortController()
    const events = new EventEmitter<CheckInEvents>()
    const results: CheckInResult[] = []
    const submitted = new Set<string>()
    const errored = new Set<string>()

    // 预填所有账号结果，避免取消后历史缺账号
    for (const openId of openIds) {
      results.push({
        openId,
        status: 'pending',
        success: false,
        message: '等待中...',
        taskName: '',
      })
    }

    // 转发事件到渲染进程
    events.on('start', (openid) => {
      sendProgress(win, 'start', openid, '开始处理...')
      const r = results.find((r) => r.openId === openid)
      if (r) {
        r.status = 'running'
        r.success = false
        r.message = '处理中...'
        r.updatedAt = new Date().toISOString()
      }
    })

    events.on('log', (message) => {
      sendProgress(win, 'log', '', message)
    })

    events.on('signInResult', (openid, result) => {
      sendProgress(win, 'signInResult', openid, `登录成功: ${result.userName} #${result.accountNo}`)
      const r = results.find((r) => r.openId === openid)
      if (r) {
        r.message = `已登录: ${result.userName}`
        r.userName = result.userName
        r.accountNo = result.accountNo
        r.schoolName = result.schoolName
      }
    })

    events.on('taskInfos', (openid, tasks) => {
      const name = tasks[0]?.taskName ?? '无任务'
      sendProgress(win, 'taskInfos', openid, `获取到任务: ${name}`)
      const r = results.find((r) => r.openId === openid)
      if (r) r.taskName = name
    })

    events.on('taskDetail', (openid, detail) => {
      sendProgress(win, 'taskDetail', openid, `签到时段: ${detail.signStartTime} ~ ${detail.signEndTime}`)
    })

    events.on('signTimeInvalid', (openid, start, end) => {
      sendProgress(win, 'signTimeInvalid', openid, `不在签到时间内 (${start}~${end})`)
      const r = results.find((r) => r.openId === openid)
      if (r) { r.status = 'time_invalid'; r.success = false; r.message = '未到打卡时间'; r.updatedAt = new Date().toISOString() }
    })

    events.on('recordStatus', (openid, status) => {
      sendProgress(win, 'recordStatus', openid, `签到状态: ${status.signStatusName}`)
    })

    events.on('signRecordResponse', (openid, success, windowKind) => {
      submitted.add(openid)
      if (success) {
        if (windowKind === 'late') {
          sendProgress(win, 'signRecordResponse', openid, '补打卡成功！')
          const r = results.find((r) => r.openId === openid)
          if (r) { r.status = 'late_success'; r.success = true; r.message = '补打卡完成'; r.signTime = new Date().toISOString(); r.updatedAt = new Date().toISOString() }
        } else {
          sendProgress(win, 'signRecordResponse', openid, '签到成功！')
          const r = results.find((r) => r.openId === openid)
          if (r) { r.status = 'success'; r.success = true; r.message = '打卡完成'; r.signTime = new Date().toISOString(); r.updatedAt = new Date().toISOString() }
        }
      } else {
        sendProgress(win, 'signRecordResponse', openid, '签到失败')
        const r = results.find((r) => r.openId === openid)
        if (r) { r.status = 'failed'; r.success = false; r.message = '签到失败'; r.updatedAt = new Date().toISOString() }
      }
    })

    events.on('wait', (time) => {
      sendProgress(win, 'wait', '', `等待 ${(time / 1000).toFixed(1)} 秒...`)
    })

    events.on('error', (openid, error) => {
      errored.add(openid)
      const msg = error instanceof Error ? error.message : String(error)
      sendProgress(win, 'error', openid, msg)
      const r = results.find((r) => r.openId === openid)
      if (r) { r.status = 'failed'; r.success = false; r.message = msg; r.updatedAt = new Date().toISOString() }
    })

    events.on('cancelled', (openid) => {
      sendProgress(win, 'cancelled', openid, '已取消')
      const r = results.find((r) => r.openId === openid)
      if (r) {
        r.status = 'cancelled'
        r.success = false
        r.message = '已取消'
        r.updatedAt = new Date().toISOString()
      }
    })

    events.on('noTask', (openid) => {
      sendProgress(win, 'noTask', openid, '没有签到任务')
      const r = results.find((r) => r.openId === openid)
      if (r) {
        r.status = 'failed'
        r.success = false
        r.message = '没有签到任务'
        r.updatedAt = new Date().toISOString()
      }
    })

    events.on('alreadySigned', (openid, signTime) => {
      const message = signTime ? `已签到，签到时间：${signTime}` : '已签到'
      sendProgress(win, 'alreadySigned', openid, message)
      const r = results.find((r) => r.openId === openid)
      if (r) {
        r.status = 'success'
        r.success = true
        r.message = message
        r.signTime = signTime
        r.updatedAt = new Date().toISOString()
      }
    })

    events.on('leave', (openid, statusName) => {
      const message = `${statusName || '请假'}（无需签到）`
      sendProgress(win, 'leave', openid, message)
      const r = results.find((r) => r.openId === openid)
      if (r) {
        r.status = 'leave'
        r.success = true
        r.message = message
        r.updatedAt = new Date().toISOString()
      }
    })

    events.on('finish', (openid) => {
      sendProgress(win, 'finish', openid, '处理完成')
      // Fallback: if status is still pending/running, mark as failed
      const r = results.find((r) => r.openId === openid)
      if (r && (r.status === 'pending' || r.status === 'running')) {
        r.status = 'failed'
        r.success = false
        r.message = '未完成签到'
        r.updatedAt = new Date().toISOString()
      }
    })

    events.on('destroy', () => {
      // 把剩余 pending/running 的标记为 cancelled（中途取消的情况）
      for (const r of results) {
        if (r.status === 'pending' || r.status === 'running') {
          r.status = 'cancelled'
          r.success = false
          r.message = '已取消'
          r.updatedAt = new Date().toISOString()
        }
      }

      // 保存历史
      const history: CheckInHistory = {
        id: Date.now().toString(36),
        timestamp: new Date().toISOString(),
        openIds: openIds,
        results,
      }
      addHistory(history)

      // 桌面通知
      const settings = getSettings()
      if (settings.enableNotifications && Notification.isSupported()) {
        const normalCount = results.filter((r) => r.status === 'success').length
        const lateCount = results.filter((r) => r.status === 'late_success').length
        const leaveCount = results.filter((r) => r.status === 'leave').length
        const failCount = results.filter(
          (r) => r.status !== 'success' && r.status !== 'late_success' && r.status !== 'leave',
        ).length
        const parts: string[] = []
        if (normalCount > 0) parts.push(`${normalCount} 个打卡完成`)
        if (lateCount > 0) parts.push(`${lateCount} 个补打卡完成`)
        if (leaveCount > 0) parts.push(`${leaveCount} 个已请假`)
        if (failCount > 0) parts.push(`${failCount} 个失败`)
        const body = parts.join('，') || '签到完成'
        new Notification({ title: 'CSUFT Safe Checkin', body, icon: getIconPath() }).show()
      }

      currentAbortController = null
    })

    try {
      await runCheckIn(openIds, events, currentAbortController.signal)
      return { success: true, results }
    } catch (err) {
      return { success: false, message: err instanceof Error ? err.message : String(err) }
    } finally {
      currentAbortController = null
    }
  })

  ipcMain.handle(IPC.CHECKIN_CANCEL, async () => {
    if (currentAbortController) {
      currentAbortController.abort()
      // 不立即置空 — 让 destroy 事件处理清理，防止新旧流程重叠
      return { success: true }
    }
    return { success: false, message: '没有正在执行的签到任务。' }
  })

  ipcMain.handle(IPC.CHECKIN_STATUS, async () => {
    return {
      isRunning: currentAbortController !== null && !currentAbortController.signal.aborted,
    }
  })
}

function sendProgress(
  win: BrowserWindow,
  type: CheckInProgressEvent['type'],
  openId: string,
  message: string,
): void {
  const event: CheckInProgressEvent = {
    type,
    openId,
    message,
    timestamp: new Date().toISOString(),
  }
  win.webContents.send(IPC.EVENT_CHECKIN_PROGRESS, event)
}
