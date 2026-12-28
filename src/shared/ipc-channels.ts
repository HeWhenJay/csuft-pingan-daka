// IPC Channel 名称和类型映射

export const IPC = {
  // OpenId
  OPENID_CAPTURE_START: 'openid:capture:start',
  OPENID_CAPTURE_STOP: 'openid:capture:stop',
  OPENID_CAPTURE_PANEL: 'openid:capture:panel',
  OPENID_OPEN_CERT_PAGE: 'openid:open-cert-page',
  OPENID_VALIDATE: 'openid:validate',
  OPENID_LIST: 'openid:list',
  OPENID_SAVE: 'openid:save',
  OPENID_DELETE: 'openid:delete',

  // Check-in
  CHECKIN_EXECUTE: 'checkin:execute',
  CHECKIN_CANCEL: 'checkin:cancel',
  CHECKIN_STATUS: 'checkin:status',

  // Schedule
  SCHEDULE_GET: 'schedule:get',
  SCHEDULE_SET: 'schedule:set',

  // Settings
  SETTINGS_GET_ALL: 'settings:get-all',
  SETTINGS_SET: 'settings:set',

  // History
  HISTORY_LIST: 'history:list',
  HISTORY_CLEAR: 'history:clear',

  // Events (main -> renderer push)
  EVENT_CHECKIN_PROGRESS: 'event:checkin-progress',
  EVENT_CAPTURE_PROGRESS: 'event:capture-progress',
  EVENT_LOG: 'event:log',
} as const

// 日志条目
export interface LogEntry {
  timestamp: string
  level: 'info' | 'warn' | 'error' | 'success' | 'debug'
  message: string
}

// 签到进度事件
export interface CheckInProgressEvent {
  type: 'start' | 'signInResult' | 'taskInfos' | 'taskDetail' | 'signTimeInvalid'
    | 'recordStatus' | 'signRecordResponse' | 'finish' | 'error' | 'log' | 'wait'
    | 'cancelled' | 'noTask' | 'alreadySigned' | 'leave'
  openId: string
  data?: unknown
  message: string
  timestamp: string
}

// OpenId 抓取进度
export interface CaptureProgressEvent {
  type:
    | 'checking_env'
    | 'starting_debugger'
    | 'proxy_ready'
    | 'certificate_setup'
    | 'waiting_for_wechat'
    | 'waiting_for_login'
    | 'captured'
    | 'validating'
    | 'validated'
    | 'error'
    | 'log'
    | 'proxy_status'
  message: string
  openId?: string
  userName?: string
  accountNo?: string
  error?: string
}

// 签到进度
export type CheckInStep =
  | 'idle'
  | 'authenticating'
  | 'fetching_tasks'
  | 'checking_status'
  | 'submitting'
  | 'verifying'
  | 'done'
  | 'error'
  | 'cancelled'
