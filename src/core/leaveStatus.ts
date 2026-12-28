import type { RecordStatus, TaskInfo } from '../api/types'

/**
 * 判断当前打卡记录是否处于请假状态（与主干 `src/index.ts` 的 `isLeaveRecordStatus` 保持一致）。
 * - `signStatus === 0` 表示已正常签到，优先级最高，不视为请假；
 * - `signStatus === 2` 或状态文案包含「请假」或任务 `leaveFlag === true` 均视为请假。
 */
export function isLeaveRecordStatus(
  recordStatus: Pick<RecordStatus, 'signStatus' | 'signStatusName'> | null | undefined,
  taskDetail?: Pick<TaskInfo, 'leaveFlag'> | null,
): boolean {
  if (!recordStatus) {
    return Boolean(taskDetail?.leaveFlag)
  }
  if (recordStatus.signStatus === 0) {
    return false
  }
  const statusName = (recordStatus.signStatusName ?? '').trim()
  if (recordStatus.signStatus === 2 || statusName.includes('请假')) {
    return true
  }
  return Boolean(taskDetail?.leaveFlag)
}
