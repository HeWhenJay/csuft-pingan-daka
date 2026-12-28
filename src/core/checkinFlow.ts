import { CheckinClient } from '../api/checkinClient'
import { getCheckInWindow, getTaskSignWindow } from './checkinWindow'
import { getDistance } from './geo'
import { isLeaveRecordStatus } from './leaveStatus'
import { maskUserName, maskAccountNo, maskOpenId } from './privacy'
import type {
  AuthTokenResponse,
  TaskInfo,
  TaskDetails,
  RecordStatus,
} from '../api/types'
import type { CheckInWindowKind } from './checkinWindow'

export interface FlowResult {
  status:
    | 'success'
    | 'late_success'
    | 'already_signed'
    | 'leave'
    | 'failed'
    | 'time_invalid'
    | 'no_task'
    | 'cancelled'
  message: string
  taskName?: string
  userName?: string
  accountNo?: string
  schoolName?: string
  signTime?: string
}

export interface CheckInFlowCallbacks {
  onLog: (message: string) => void
  onWait: (ms: number) => void
  onSignInResult: (result: AuthTokenResponse) => void
  onTaskInfos: (tasks: TaskInfo[]) => void
  onTaskDetail: (detail: TaskDetails) => void
  onRecordStatus: (status: RecordStatus) => void
  onSignRecordResult: (success: boolean, windowKind: CheckInWindowKind) => void
  onDone: (result: FlowResult) => void
  onError: (result: FlowResult) => void
}

export interface CheckInSettings {
  minDelayMs: number
  maxDelayMs: number
  gpsOffsetMax: number
}

const DEFAULT_SETTINGS: CheckInSettings = {
  minDelayMs: 1000,
  maxDelayMs: 3000,
  gpsOffsetMax: 0.001,
}

function randomDelay(settings: CheckInSettings): number {
  return (
    settings.minDelayMs +
    Math.random() * (settings.maxDelayMs - settings.minDelayMs)
  )
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function runCheckInFlow(
  openId: string,
  callbacks: CheckInFlowCallbacks,
  settings: CheckInSettings = DEFAULT_SETTINGS,
  signal?: AbortSignal,
): Promise<void> {
  const client = new CheckinClient(openId)

  try {
    // Abort check
    if (signal?.aborted) {
      callbacks.onError({ status: 'cancelled', message: '签到已取消。' })
      return
    }

    // Delay
    let wait = randomDelay(settings)
    callbacks.onWait(wait)
    callbacks.onLog(`等待 ${(wait / 1000).toFixed(1)} 秒，避免风控...`)
    await sleep(wait)
    if (signal?.aborted) {
      callbacks.onError({ status: 'cancelled', message: '签到已取消。' })
      return
    }

    // Step 2: login
    callbacks.onLog(`正在登录... openId: ${maskOpenId(openId)}`)
    let authInfo: AuthTokenResponse
    try {
      authInfo = await client.signInWithOpenId()
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      callbacks.onError({
        status: 'failed',
        message: `登录失败: ${msg}`,
      })
      return
    }
    callbacks.onSignInResult(authInfo)
    callbacks.onLog(
      `登录成功！${maskUserName(authInfo.userName)} @ ${authInfo.schoolName} #${maskAccountNo(authInfo.accountNo)}`,
    )

    // Delay
    wait = randomDelay(settings)
    callbacks.onWait(wait)
    callbacks.onLog(`等待 ${(wait / 1000).toFixed(1)} 秒，获取任务信息...`)
    await sleep(wait)
    if (signal?.aborted) {
      callbacks.onError({ status: 'cancelled', message: '签到已取消。' })
      return
    }

    // Step 3: list tasks
    let taskInfos: TaskInfo[]
    try {
      taskInfos = await client.listTask()
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      callbacks.onError({
        status: 'failed',
        message: `获取任务列表失败: ${msg}`,
        userName: authInfo.userName,
        accountNo: authInfo.accountNo,
        schoolName: authInfo.schoolName,
      })
      return
    }
    callbacks.onTaskInfos(taskInfos)

    if (taskInfos.length === 0) {
      callbacks.onError({
        status: 'no_task',
        message: '没有找到签到任务。',
        userName: authInfo.userName,
        accountNo: authInfo.accountNo,
        schoolName: authInfo.schoolName,
      })
      callbacks.onLog('没有找到签到任务。')
      return
    }
    const task = taskInfos[0]
    callbacks.onLog(`获取到 ${taskInfos.length} 个任务，选择第 1 个: ${task.taskName}`)

    // Delay
    wait = randomDelay(settings)
    callbacks.onWait(wait)
    await sleep(wait)
    if (signal?.aborted) {
      callbacks.onError({ status: 'cancelled', message: '签到已取消。' })
      return
    }

    // Step 4: get task detail
    let taskDetail: TaskDetails
    try {
      taskDetail = await client.getTask(task.taskId)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      callbacks.onError({
        status: 'failed',
        message: `获取任务详情失败: ${msg}`,
        taskName: task.taskName,
        userName: authInfo.userName,
        accountNo: authInfo.accountNo,
        schoolName: authInfo.schoolName,
      })
      return
    }
    callbacks.onTaskDetail(taskDetail)
    callbacks.onLog(
      `可签到时间: ${taskDetail.signStartTime} ~ ${taskDetail.signEndTime}`,
    )

    // Delay
    wait = randomDelay(settings)
    callbacks.onWait(wait)
    callbacks.onLog(`等待 ${(wait / 1000).toFixed(1)} 秒，获取签到状态...`)
    await sleep(wait)
    if (signal?.aborted) {
      callbacks.onError({ status: 'cancelled', message: '签到已取消。' })
      return
    }

    // Step 5: get record status
    let recordStatus: RecordStatus
    try {
      recordStatus = await client.getRecordStatus(taskDetail.taskId)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      callbacks.onError({
        status: 'failed',
        message: `获取签到状态失败: ${msg}`,
        taskName: taskDetail.taskName,
        userName: authInfo.userName,
        accountNo: authInfo.accountNo,
        schoolName: authInfo.schoolName,
      })
      return
    }
    callbacks.onRecordStatus(recordStatus)
    callbacks.onLog(`当前签到状态: ${recordStatus.signStatusName}`)

    if (recordStatus.signStatus === 0) {
      const result: FlowResult = {
        status: 'already_signed',
        message: '已签到',
        taskName: taskDetail.taskName,
        userName: authInfo.userName,
        accountNo: authInfo.accountNo,
        schoolName: authInfo.schoolName,
        signTime: recordStatus.signTime,
      }
      callbacks.onLog(
        `已签到，签到时间: ${recordStatus.signTime}，跳过。`,
      )
      callbacks.onDone(result)
      return
    }

    if (isLeaveRecordStatus(recordStatus, taskDetail)) {
      const statusLabel = recordStatus.signStatusName?.trim() || '请假'
      const result: FlowResult = {
        status: 'leave',
        message: `${statusLabel}（无需签到）`,
        taskName: taskDetail.taskName,
        userName: authInfo.userName,
        accountNo: authInfo.accountNo,
        schoolName: authInfo.schoolName,
      }
      callbacks.onLog(`当前处于${statusLabel}状态，无需签到，跳过。`)
      callbacks.onDone(result)
      return
    }

    // Step 5.5: resolve actual server task sign window (fallback to default window if fields missing)
    const windowKind: CheckInWindowKind =
      recordStatus.signDate && taskDetail.signStartTime && taskDetail.signEndTime
        ? getTaskSignWindow(
            recordStatus.signDate,
            taskDetail.signStartTime,
            taskDetail.signEndTime,
          )
        : getCheckInWindow().kind

    if (windowKind === 'closed') {
      const timeRange =
        taskDetail.signStartTime && taskDetail.signEndTime
          ? `${taskDetail.signStartTime}~${taskDetail.signEndTime}，补签至 23:30`
          : '21:00~23:30'
      const result: FlowResult = {
        status: 'time_invalid',
        message: `当前不在签到时间内（UTC+8：${timeRange}）`,
        taskName: taskDetail.taskName,
        userName: authInfo.userName,
        accountNo: authInfo.accountNo,
        schoolName: authInfo.schoolName,
      }
      callbacks.onLog(result.message)
      callbacks.onError(result)
      return
    }

    // Step 6: GPS offset
    const signLat =
      parseFloat(taskDetail.dormitoryRegisterVO.locationLat!) +
      Math.random() * settings.gpsOffsetMax
    const signLng =
      parseFloat(taskDetail.dormitoryRegisterVO.locationLng!) +
      Math.random() * settings.gpsOffsetMax
    const distance = getDistance(
      signLat,
      signLng,
      parseFloat(taskDetail.dormitoryRegisterVO.locationLat!),
      parseFloat(taskDetail.dormitoryRegisterVO.locationLng!),
    )
    callbacks.onLog(
      `定位参数已生成，距宿舍楼约 ${distance}m`,
    )

    // Delay
    wait = randomDelay(settings)
    callbacks.onWait(wait)
    callbacks.onLog(`等待 ${(wait / 1000).toFixed(1)} 秒，提交签到...`)
    await sleep(wait)
    if (signal?.aborted) {
      callbacks.onError({
        status: 'cancelled',
        message: '签到已取消。',
        taskName: taskDetail.taskName,
        userName: authInfo.userName,
        accountNo: authInfo.accountNo,
        schoolName: authInfo.schoolName,
      })
      return
    }

    // Step 7: sign
    let signResult: boolean
    try {
      signResult = await client.signRecord({
        taskId: taskDetail.taskId,
        signLat,
        signLng,
        roomId: taskDetail.dormitoryRegisterVO.roomId!,
        allowOutsideTaskTime: windowKind === 'late',
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      callbacks.onError({
        status: 'failed',
        message: `提交签到失败: ${msg}`,
        taskName: taskDetail.taskName,
        userName: authInfo.userName,
        accountNo: authInfo.accountNo,
        schoolName: authInfo.schoolName,
      })
      return
    }

    callbacks.onSignRecordResult(signResult, windowKind)
    const status = windowKind === 'late' ? 'late_success' : 'success'
    const msg = windowKind === 'late' ? '补打卡完成' : '打卡完成'
    callbacks.onLog(msg)

    callbacks.onDone({
      status,
      message: msg,
      taskName: taskDetail.taskName,
      userName: authInfo.userName,
      accountNo: authInfo.accountNo,
      schoolName: authInfo.schoolName,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    callbacks.onError({
      status: 'failed',
      message: `签到流程异常: ${msg}`,
    })
  }
}

// ---- connectivity / status check only (no signRecord) ----

export interface CheckStatusCallbacks {
  onLog: (message: string) => void
  onDone: (info: {
    loggedIn: boolean
    authInfo?: AuthTokenResponse
    taskInfos?: TaskInfo[]
    taskDetail?: TaskDetails
    recordStatus?: RecordStatus
    message: string
  }) => void
  onError: (message: string) => void
}

export async function runStatusCheck(
  openId: string,
  callbacks: CheckStatusCallbacks,
  signal?: AbortSignal,
): Promise<void> {
  const client = new CheckinClient(openId)

  try {
    callbacks.onLog(`正在登录... openId: ${maskOpenId(openId)}`)
    let authInfo: AuthTokenResponse
    try {
      authInfo = await client.signInWithOpenId()
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      callbacks.onError(`登录失败: ${msg}`)
      return
    }
    callbacks.onLog(
      `登录成功！${maskUserName(authInfo.userName)} @ ${authInfo.schoolName} #${maskAccountNo(authInfo.accountNo)}`,
    )

    if (signal?.aborted) {
      callbacks.onError('检查已取消。')
      return
    }

    callbacks.onLog('获取任务列表...')
    let taskInfos: TaskInfo[]
    try {
      taskInfos = await client.listTask()
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      callbacks.onError(`获取任务列表失败: ${msg}`)
      return
    }
    callbacks.onLog(`获取到 ${taskInfos.length} 个任务`)

    if (taskInfos.length === 0) {
      callbacks.onDone({
        loggedIn: true,
        authInfo,
        taskInfos: [],
        message: '登录成功，但没有找到签到任务。',
      })
      return
    }

    const task = taskInfos[0]
    callbacks.onLog(`获取任务详情: ${task.taskName}...`)
    let taskDetail: TaskDetails
    try {
      taskDetail = await client.getTask(task.taskId)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      callbacks.onError(`获取任务详情失败: ${msg}`)
      return
    }
    callbacks.onLog(
      `任务详情: ${taskDetail.signStartTime} ~ ${taskDetail.signEndTime}`,
    )

    if (signal?.aborted) {
      callbacks.onError('检查已取消。')
      return
    }

    callbacks.onLog('获取签到状态...')
    let recordStatus: RecordStatus
    try {
      recordStatus = await client.getRecordStatus(taskDetail.taskId)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      callbacks.onError(`获取签到状态失败: ${msg}`)
      return
    }
    callbacks.onLog(`签到状态: ${recordStatus.signStatusName}`)

    callbacks.onDone({
      loggedIn: true,
      authInfo,
      taskInfos,
      taskDetail,
      recordStatus,
      message:
        recordStatus.signStatus === 0
          ? '已签到'
          : isLeaveRecordStatus(recordStatus, taskDetail)
            ? `${recordStatus.signStatusName?.trim() || '请假'}（无需签到）`
            : recordStatus.signStatus === 3
              ? '未签到（可签到）'
              : `签到状态: ${recordStatus.signStatusName}`,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    callbacks.onError(`检查流程异常: ${msg}`)
  }
}
