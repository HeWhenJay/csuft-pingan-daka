import type { getDistance } from '../core/geo'
import type { md5 } from '../core/hash'

export interface stuSignData {
  taskId: string
  scanType: string
  roomId: string
  isLateStuTakePhoto: number
  signLat: number
  signLng: number
  locationAccuracy: ReturnType<typeof getDistance>
  stuTaskId: ReturnType<typeof md5>
  signType: 0
  scanCode: ''
  fileId?: string
}

export interface AuthDetail {
  sysAuthType: string
  isSysUserSecondAuth: boolean
}

export interface AuthTokenResponse {
  access_token: string
  token_type: 'bearer' | string
  refresh_token: string
  expires_in: number
  scope: string
  passWordLevel: number
  avatarUrl: string
  accountType: number
  userName: string
  roleType: string
  userId: string
  lastLoginTime: string
  oauthId: string | null
  accountNo: string
  tenantId: string
  roleName: string
  userType: number
  detail: AuthDetail
  schoolName: string
  jti: string
}

export interface DormitoryRegisterDetail {
  bedId: string
  userId: string
  roomId: string
  locationLat: string
  locationLng: string
  dormName: string
  roomNo: string
  bedNo: string
  [key: string]: unknown
}

export type DormitoryRegisterVO = Partial<DormitoryRegisterDetail>

export interface TaskInfo {
  taskId: string
  taskName: string
  taskStartDate: string
  taskEndDate: string
  taskType: string
  signStartTime: string
  signEndTime: string
  autoSign: number
  openLocate: number
  locationAccuracy: string
  scanSign: number
  openRemind: number
  remindTime: number
  signWeek: string
  taskStatus: number
  codeRefreshTime: number | null
  openTakePhoto: number | null
  isFdy: number
  fdyTime: string
  isUser: number
  userTime: string
  isNextDay: number
  nextDayTime: string
  isDormMaster: number
  dormMasterTime: string
  isAllowFdyEdit: number
  isStaySchoolTask: number
  scanType: string
  isAllowSpecialSign: number
  isLateStuTakePhoto: number
  isAllowFdyAddWhiteList: number
  allowLateSignTime: string
  useStaySchModule: number
  isFdyBefore: number
  fdyBeforeTime: string
  createTime: string
  createUser: string
  updateTime: string
  updateUser: string
  isQuote: number
  checkField: boolean
  userDataSql: string
  userDataType: string
  taskTypeName: string
  grade: number
  userId: string
  leaveUserId: string
  signDate: string
  leaderUser: string
  notSignDates: string[]
  dormitoryRegisterVO: DormitoryRegisterVO
  leader: boolean
  leaveFlag: boolean
  locFlag: boolean
  lxFlag: boolean
  wsFlag: boolean
  bmdFlag: boolean
  yqdCount: number
  qdCount: number
  wqdCount: number
  wqdwqrCount: number
  wqdyqrCount: number
  leaveCount: number
  cdCount: number
  cdwqrCount: number
  cdyqrCount: number
  nowDate: string
  scanTypeName: string
  departmentId: string
  majorId: string
  classId: string
}

export interface TaskDetails extends TaskInfo {
  dormitoryRegisterVO: DormitoryRegisterDetail
}

export interface TaskListData {
  records: TaskInfo[]
  total: number
  size: number
  current: number
  pages: number
}

export interface ApiResponse<T> {
  code: number
  success: boolean
  data: T
  msg: string
}

export type TaskListResponse = ApiResponse<TaskListData>
export type TaskDetailResponse = ApiResponse<TaskInfo>

export interface RecordStatus {
  id: string
  taskId: string
  userId: string
  signDate: string
  signTime: string
  signAddress: string
  signLat: string
  signLng: string
  leadUserId: string
  signType: number
  signStatus: number
  signWeek: string
  locationAccuracy: string
  fileId: string
  isFdyEdit: number
  roomId: string
  createTime: string
  createUser: string
  updateTime: string
  updateUser: string
  secondValidateStatus: number
  scanCode: string
  checkResult: string
  situation: string
  otherReason: string
  isLateSign: number
  lateSignTime: string
  isQuote: number
  checkField: boolean
  userDataSql: string
  userDataType: string
  isShowBtn: boolean
  isLateSignName: string
  signStatusName: string
  startDate: string
  endDate: string
  leaveStart: string
  leaveEnd: string
  startTime: string
  endTime: string
  type: string
  taskType: number
  taskName: string
  xh: string
  xm: string
  xbm: string
  xbmName: string
  bjmc: string
  zymc: string
  dwmc: string
  grade: number
  noticeUserId: string
  userNum: number
  dormId: string
  dormName: string
  dormInfo: string
  callbackDate: string
  callbackTime: string
  allowLateSignTime: string
  sj: string
  signStartTime: string
  signEndTime: string
}

export type RecordStatusResponse = ApiResponse<RecordStatus>

export interface CheckInHistoryEntry {
  id: string
  timestamp: string
  openId: string
  taskName: string
  status: 'success' | 'late_success' | 'leave' | 'failed' | 'cancelled' | 'time_invalid' | 'already_signed' | 'no_task'
  message: string
  userName?: string
  accountNo?: string
  schoolName?: string
  signTime?: string
  accountLabel?: string
}
