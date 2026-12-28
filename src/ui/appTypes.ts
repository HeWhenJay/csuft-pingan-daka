export type AppTab = 'home' | 'checkin' | 'batch' | 'profile'

export type SignWindowKind = 'normal' | 'late' | 'closed'

export interface CheckInfo {
  taskName: string
  signDate: string
  signStartTime: string
  signEndTime: string
  signStatus: number
  signStatusName: string
  isLeave?: boolean
  platform: string
  accountId: string
}
