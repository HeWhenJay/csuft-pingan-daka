import { EventEmitter } from 'node:events'
import unsafeDorm, { getDistance, isLeaveRecordStatus } from '../lib/unsafe-dorm'
import type { AuthTokenResponse, RecordStatus, TaskDetails, TaskInfo } from '../lib/types'
import { getSettings } from './persistence'
import { getCheckInWindow, getTaskSignWindow } from './checkin-time-window'
import type { CheckInWindowKind } from './checkin-time-window'

export interface CheckInEvents {
  wait: [time: number]
  log: [message: string]
  error: [openid: string, error: unknown]
  start: [openid: string]
  finish: [openid: string]
  signInResult: [openid: string, signInResult: AuthTokenResponse]
  taskInfos: [openid: string, taskInfos: TaskInfo[]]
  taskDetail: [openid: string, taskDetail: TaskDetails]
  signTimeInvalid: [openid: string, startTime: string, endTime: string]
  recordStatus: [openid: string, recordStatus: RecordStatus]
  signRecordResponse: [openid: string, success: boolean, windowKind: CheckInWindowKind]
  cancelled: [openid: string]
  noTask: [openid: string]
  alreadySigned: [openid: string, signTime?: string]
  leave: [openid: string, statusName?: string]
  destroy: []
}

let isRunning = false

export function isCheckInRunning(): boolean {
  return isRunning
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export async function runCheckIn(
  openids: string[],
  events: EventEmitter<CheckInEvents>,
  signal?: AbortSignal,
) {
  if (isRunning) {
    throw new Error('已有签到任务正在执行中。')
  }
  if (openids.length === 0) {
    throw new Error('请设置至少一个有效的 openid。')
  }

  isRunning = true
  try {
    const settings = getSettings()

    const cancelledIds = new Set<string>()

    const emitCancelledFrom = (startIndex: number) => {
      for (let i = startIndex; i < openids.length; i++) {
        const id = openids[i]
        if (!cancelledIds.has(id)) {
          cancelledIds.add(id)
          events.emit('cancelled', id)
        }
      }
    }

    for (let index = 0; index < openids.length; index++) {
      const openid = openids[index]

      if (signal?.aborted) {
        events.emit('log', '签到已取消。')
        emitCancelledFrom(index)
        break
      }

      events.emit('start', openid)

    let waitTime = settings.minDelayMs + Math.random() * (settings.maxDelayMs - settings.minDelayMs)
    events.emit('wait', waitTime)
    events.emit('log', `等待 ${(waitTime / 1000).toFixed(1)} 秒，避免风控...`)

    await sleep(waitTime)
    if (signal?.aborted) { emitCancelledFrom(index); break }

    const App = new unsafeDorm({ openId: openid, signal })

    try {
      events.emit('log', `正在登录... openId: ${openid.slice(0, 12)}...`)
      const signInResult = await App.signInWithOpenId()
      events.emit('signInResult', openid, signInResult)
      events.emit('log', `登录成功！${signInResult.userName} @ ${signInResult.schoolName} #${signInResult.accountNo}`)

      waitTime = settings.minDelayMs + Math.random() * (settings.maxDelayMs - settings.minDelayMs)
      events.emit('wait', waitTime)
      events.emit('log', `等待 ${(waitTime / 1000).toFixed(1)} 秒，获取任务信息...`)
      await sleep(waitTime)
      if (signal?.aborted) { emitCancelledFrom(index); break }

      const taskInfos = await App.listTask()
      events.emit('taskInfos', openid, taskInfos)
      if (taskInfos.length === 0) {
        events.emit('noTask', openid)
        events.emit('log', '没有找到签到任务。')
        events.emit('finish', openid)
        continue
      }

      events.emit('log', `获取到 ${taskInfos.length} 个任务，选择第 1 个: ${taskInfos[0].taskName}`)

      waitTime = settings.minDelayMs + Math.random() * (settings.maxDelayMs - settings.minDelayMs)
      events.emit('wait', waitTime)
      await sleep(waitTime)
      if (signal?.aborted) { emitCancelledFrom(index); break }

      const taskDetail = await App.getTask(taskInfos[0].taskId)
      events.emit('taskDetail', openid, taskDetail)
      events.emit('log', `可签到时间: ${taskDetail.signStartTime} ~ ${taskDetail.signEndTime}`)

      waitTime = settings.minDelayMs + Math.random() * (settings.maxDelayMs - settings.minDelayMs)
      events.emit('wait', waitTime)
      events.emit('log', `等待 ${(waitTime / 1000).toFixed(1)} 秒，获取签到状态...`)
      await sleep(waitTime)
      if (signal?.aborted) { emitCancelledFrom(index); break }

      const recordStatus = await App.getRecordStatus(taskDetail.taskId)
      events.emit('recordStatus', openid, recordStatus)
      events.emit('log', `当前签到状态: ${recordStatus.signStatusName}`)

      if (recordStatus.signStatus === 0) {
        events.emit('alreadySigned', openid, recordStatus.signTime)
        events.emit('log', `已签到，签到时间: ${recordStatus.signTime}，跳过。`)
        events.emit('finish', openid)
        continue
      }

      if (isLeaveRecordStatus(recordStatus, taskDetail)) {
        const statusLabel = recordStatus.signStatusName?.trim() || '请假'
        events.emit('leave', openid, statusLabel)
        events.emit('log', `当前处于${statusLabel}状态，无需签到，跳过。`)
        events.emit('finish', openid)
        continue
      }

      const windowKind: CheckInWindowKind =
        recordStatus.signDate && taskDetail.signStartTime && taskDetail.signEndTime
          ? getTaskSignWindow(recordStatus.signDate, taskDetail.signStartTime, taskDetail.signEndTime)
          : getCheckInWindow().kind

      if (windowKind === 'closed') {
        const startLabel = taskDetail.signStartTime || '21:00:00'
        const endLabel = taskDetail.signEndTime || '23:30:00'
        events.emit('signTimeInvalid', openid, startLabel, endLabel)
        events.emit('log', `当前不在签到时间内（UTC+8：${startLabel}~${endLabel}，补签至 23:30），跳过。`)
        events.emit('finish', openid)
        continue
      }

      const signLat = parseFloat(taskDetail.dormitoryRegisterVO.locationLat!) + Math.random() * settings.gpsOffsetMax
      const signLng = parseFloat(taskDetail.dormitoryRegisterVO.locationLng!) + Math.random() * settings.gpsOffsetMax

      const distance = getDistance(
        signLat, signLng,
        parseFloat(taskDetail.dormitoryRegisterVO.locationLat!),
        parseFloat(taskDetail.dormitoryRegisterVO.locationLng!),
      )

      events.emit('log', `签到位置: ${signLat}, ${signLng}，距宿舍楼约 ${distance}m`)

      waitTime = settings.minDelayMs + Math.random() * (settings.maxDelayMs - settings.minDelayMs)
      events.emit('wait', waitTime)
      events.emit('log', `等待 ${(waitTime / 1000).toFixed(1)} 秒，提交签到...`)
      await sleep(waitTime)
      if (signal?.aborted) { emitCancelledFrom(index); break }

      const signResult = await App.signRecord({
        taskId: taskDetail.taskId,
        signLat,
        signLng,
        roomId: taskDetail.dormitoryRegisterVO.roomId!,
        allowOutsideTaskTime: windowKind === 'late',
      })

      events.emit('signRecordResponse', openid, signResult, windowKind)
      events.emit('log', signResult ? '签到成功！' : '签到失败')
      events.emit('finish', openid)
    } catch (error) {
      events.emit('error', openid, error)
      events.emit('log', `签到失败: ${error instanceof Error ? error.message : String(error)}`)
      events.emit('finish', openid)
    }
  }

  events.emit('log', '所有 openid 均已处理完成。')
  events.emit('destroy')
  } finally {
    isRunning = false
  }
}
