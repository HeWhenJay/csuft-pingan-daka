import { md5, base64 } from '../core/hash'
import { getDistance } from '../core/geo'
import { isLeaveRecordStatus } from '../core/leaveStatus'
import {
  BASE_API_URL,
  BASE_TOKEN_FOR_AUTHORIZATION,
  LOGIN_API_URL,
  LIST_TASK_API_URL,
  GET_TASK_API_URL,
  GET_RECORD_STATUS_API_URL,
  SIGN_RECORD_API_URL,
  RANDOM_UA,
} from './constants'
import { httpRequest, serializeFormBody } from './httpClient'
import type {
  AuthTokenResponse,
  TaskInfo,
  TaskDetails,
  RecordStatus,
} from './types'

const REFERER =
  'https://servicewechat.com/wx0e47c34c9982aa09/7/page-frame.html'

export class CheckinClient {
  private openId: string
  private accessToken: string | null = null
  private taskList: Map<string, TaskInfo> = new Map()
  private userAgent: string
  public authInfo: AuthTokenResponse | null = null

  constructor(openId: string) {
    this.openId = openId
    this.userAgent = RANDOM_UA()
  }

  private requireAccessToken(): string {
    if (!this.accessToken) {
      throw new Error('尚未登录，请先调用 signInWithOpenId()。')
    }
    return this.accessToken
  }

  calcSignHeader(url: string, token: string, timestamp?: string): string {
    const nowTimeStamp = timestamp || new Date().getTime().toString()
    const firstHash = md5(`${nowTimeStamp}${token}`)
    const urlObj = new URL(url, BASE_API_URL)
    const secondHash = md5(`${urlObj.pathname}?sign=${firstHash}`)
    return `${secondHash}1.${base64(nowTimeStamp)}`
  }

  // ---- login headers: User-Agent, Content-Type, Tenant-Id, Web-Type, Authorization, referer ----

  async signInWithOpenId(): Promise<AuthTokenResponse> {
    const url = `${BASE_API_URL}${LOGIN_API_URL}`

    const body = serializeFormBody({
      tenantId: '000000',
      grant_type: 'wxapp',
      username: '',
      password: '',
      scope: 'all',
      bindState: '0',
      openid: this.openId,
    })

    const response = await httpRequest({
      url,
      method: 'POST',
      headers: {
        'User-Agent': this.userAgent,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Tenant-Id': '000000',
        'Web-Type': 'wxapp',
        Authorization: `Basic ${BASE_TOKEN_FOR_AUTHORIZATION}`,
        referer: REFERER,
      },
      body,
      timeout: 30000,
    })

    const data = response.data as AuthTokenResponse

    if (!data.access_token || data.access_token.trim() === '') {
      const raw = data as unknown as Record<string, unknown>
      throw new Error(
        `[登录] access_token 为空 (code: ${raw.code ?? 'N/A'}, msg: ${raw.msg ?? 'N/A'})`,
      )
    }

    if (
      (!data.userName || data.userName.trim() === '') &&
      (!data.accountNo || data.accountNo.trim() === '')
    ) {
      throw new Error(
        '[登录] 未能获取用户信息 — 该 OpenId 可能无效或账号未绑定。',
      )
    }

    this.accessToken = data.access_token
    this.authInfo = data
    return data
  }

  // ---- listTask/getTask headers: User-Agent, Authorization, Flysource-Sign, Flysource-Auth, Referer ----

  async listTask(
    currentPage: number = 1,
    pageSize: number = 10,
  ): Promise<TaskInfo[]> {
    const url = `${BASE_API_URL}${LIST_TASK_API_URL}?current=${currentPage}&size=${pageSize}`

    const response = await httpRequest({
      url,
      method: 'GET',
      headers: {
        'User-Agent': this.userAgent,
        Authorization: `Basic ${BASE_TOKEN_FOR_AUTHORIZATION}`,
        'Flysource-Sign': this.calcSignHeader(url, this.requireAccessToken()),
        'Flysource-Auth': this.requireAccessToken(),
        Referer: REFERER,
      },
      timeout: 30000,
    })

    const body = response.data as {
      code: number
      success: boolean
      msg: string
      data: { records: TaskInfo[]; total: number }
    }

    if (!body.success) {
      throw new Error(
        `[列表任务] 失败 (code: ${body.code}, msg: ${body.msg ?? 'N/A'})`,
      )
    }

    if (!body.data || !Array.isArray(body.data.records)) {
      throw new Error(
        `[列表任务] 返回数据异常 (code: ${body.code}, hasData: ${body.data != null}, recordCount: ${body.data?.records?.length ?? 'N/A'})`,
      )
    }

    body.data.records.forEach((task) => {
      this.taskList.set(task.taskId, task)
    })

    return body.data.records
  }

  async getTask(taskId: string): Promise<TaskDetails> {
    const url = `${BASE_API_URL}${GET_TASK_API_URL}?taskId=${taskId}`

    const response = await httpRequest({
      url,
      method: 'GET',
      headers: {
        'User-Agent': this.userAgent,
        Authorization: `Basic ${BASE_TOKEN_FOR_AUTHORIZATION}`,
        'Flysource-Sign': this.calcSignHeader(url, this.requireAccessToken()),
        'Flysource-Auth': this.requireAccessToken(),
        Referer: REFERER,
      },
      timeout: 30000,
    })

    const body = response.data as {
      code: number
      success: boolean
      msg: string
      data: TaskDetails
    }

    if (!body.success) {
      throw new Error(
        `[任务详情] 失败 (code: ${body.code}, msg: ${body.msg ?? 'N/A'})`,
      )
    }

    if (!body.data || body.data.taskId !== taskId) {
      throw new Error(
        `[任务详情] 返回数据异常 (code: ${body.code}, expectedTaskId: ${taskId}, actualTaskId: ${body.data?.taskId ?? 'N/A'})`,
      )
    }

    this.taskList.set(taskId, body.data)
    return body.data
  }

  // ---- getRecordStatus headers: User-Agent, Flysource-Sign, Flysource-Auth, Referer (NO Authorization) ----

  async getRecordStatus(taskId: string): Promise<RecordStatus> {
    const url = `${BASE_API_URL}${GET_RECORD_STATUS_API_URL}?taskId=${taskId}`

    const response = await httpRequest({
      url,
      method: 'GET',
      headers: {
        'User-Agent': this.userAgent,
        'Flysource-Sign': this.calcSignHeader(url, this.requireAccessToken()),
        'Flysource-Auth': this.requireAccessToken(),
        Referer: REFERER,
      },
      timeout: 30000,
    })

    const body = response.data as {
      code: number
      success: boolean
      msg: string
      data: RecordStatus
    }

    if (!body.success) {
      throw new Error(
        `[签到状态] 失败 (code: ${body.code}, msg: ${body.msg ?? 'N/A'})`,
      )
    }

    if (!body.data) {
      throw new Error(
        `[签到状态] 返回数据异常 (code: ${body.code}, hasData: ${body.data != null})`,
      )
    }

    return body.data
  }

  // ---- signRecord headers: Content-Type, User-Agent, Flysource-Sign, Flysource-Auth, Referer (NO Authorization) ----

  async signRecord(args: {
    taskId: string
    signLat: number
    signLng: number
    roomId: string
    allowOutsideTaskTime?: boolean
  }): Promise<boolean> {
    const taskInfo = this.taskList.get(args.taskId)
    if (!taskInfo) {
      throw new Error('[提交签到] 请先获取任务详情。')
    }

    const processedLat = parseFloat(args.signLat.toFixed(6))
    const processedLng = parseFloat(args.signLng.toFixed(6))

    // Check record status
    const recordStatus = await this.getRecordStatus(args.taskId)
    if (recordStatus.signStatus === 0) {
      throw new Error('[提交签到] 当前已签到，无需重复提交。')
    }
    if (isLeaveRecordStatus(recordStatus, taskInfo)) {
      const label = recordStatus.signStatusName?.trim() || '请假'
      throw new Error(`[提交签到] 当前处于${label}状态，无需提交签到。`)
    }
    if (recordStatus.signStatus !== 3) {
      throw new Error(
        `[提交签到] 签到状态异常 (signStatus=${recordStatus.signStatus})，可能已签到或不在可签到状态。`,
      )
    }

    const dormVO = taskInfo.dormitoryRegisterVO
    if (!dormVO?.locationLat || !dormVO?.locationLng) {
      throw new Error('[提交签到] 任务缺少宿舍定位信息。')
    }

    const locationAccuracy = getDistance(
      processedLat,
      processedLng,
      parseFloat(String(dormVO.locationLat)),
      parseFloat(String(dormVO.locationLng)),
    )

    if (locationAccuracy >= parseFloat(taskInfo.locationAccuracy)) {
      throw new Error(
        `[提交签到] 定位偏差过大 (${locationAccuracy}m)，签到失败。`,
      )
    }

    if (args.roomId !== dormVO.roomId) {
      throw new Error('[提交签到] 房间 ID 不匹配。')
    }

    if (taskInfo.openTakePhoto === 1) {
      throw new Error('[提交签到] 该任务需要拍照，当前版本不支持。')
    }

    if (!args.allowOutsideTaskTime) {
      const now = new Date()
      const signStartTime = new Date(
        `${recordStatus.signDate}T${taskInfo.signStartTime}+0800`,
      )
      const signEndTime = new Date(
        `${recordStatus.signDate}T${taskInfo.signEndTime}+0800`,
      )
      if (now < signStartTime || now > signEndTime) {
        throw new Error('[提交签到] 当前不在签到时间范围内。')
      }
    }

    const stuTaskId = md5(
      JSON.stringify({
        latitude: processedLat.toString(),
        longitude: processedLng.toString(),
        locationAccuracy: locationAccuracy.toString(),
        signDate: recordStatus.signDate,
        taskId: args.taskId,
        fileId: '',
      }),
    )

    const url = `${BASE_API_URL}${SIGN_RECORD_API_URL}`

    const response = await httpRequest({
      url,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': this.userAgent,
        'Flysource-Sign': this.calcSignHeader(url, this.requireAccessToken()),
        'Flysource-Auth': this.requireAccessToken(),
        Referer: REFERER,
      },
      body: {
        taskId: args.taskId,
        scanType: taskInfo.scanType,
        roomId: args.roomId,
        isLateStuTakePhoto: taskInfo.isLateStuTakePhoto,
        signLat: processedLat,
        signLng: processedLng,
        locationAccuracy,
        stuTaskId,
        signType: 0,
        scanCode: '',
      },
      timeout: 30000,
    })

    const body = response.data as {
      code: number
      success: boolean
      msg: string
      message: string
    }

    if (!body.success) {
      throw new Error(
        `[提交签到] 失败 (code: ${body.code}, msg: ${body.msg ?? body.message ?? 'N/A'})`,
      )
    }

    // Recheck
    const recheck = await this.getRecordStatus(args.taskId)
    if (recheck.signStatus !== 0) {
      throw new Error(
        `[提交签到] 提交后复查未通过 (signStatus=${recheck.signStatus})`,
      )
    }

    return true
  }

  isLoggedIn(): boolean {
    return this.accessToken !== null
  }
}
