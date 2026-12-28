import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parseRegQueryValue } from '../src/main/services/windows-proxy.ts'
import { isLeaveRecordStatus } from '../src/main/lib/unsafe-dorm.ts'
import { getTaskSignWindow } from '../src/main/services/checkin-time-window.ts'

describe('parseRegQueryValue', () => {
  it('parses REG_DWORD and REG_SZ values from Windows reg query output', () => {
    const enableOut = [
      '',
      'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
      '    ProxyEnable    REG_DWORD    0x1',
      '',
    ].join('\r\n')
    const serverOut = [
      'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
      '    ProxyServer    REG_SZ    127.0.0.1:7890',
    ].join('\n')

    assert.equal(parseRegQueryValue(enableOut, 'ProxyEnable'), '0x1')
    assert.equal(parseRegQueryValue(serverOut, 'ProxyServer'), '127.0.0.1:7890')
    assert.equal(parseRegQueryValue('ERROR: The system was unable to find the specified registry key or value.', 'ProxyServer'), null)
  })
})

describe('isLeaveRecordStatus', () => {
  it('treats signStatus=2, leave wording, or leaveFlag as leave unless signStatus=0', () => {
    assert.equal(isLeaveRecordStatus({ signStatus: 2, signStatusName: '请假' }), true)
    assert.equal(isLeaveRecordStatus({ signStatus: 3, signStatusName: '已请假' }), true)
    assert.equal(isLeaveRecordStatus({ signStatus: 3, signStatusName: '未签到' }, { leaveFlag: true }), true)
    assert.equal(isLeaveRecordStatus({ signStatus: 0, signStatusName: '正常签到' }, { leaveFlag: true }), false)
    assert.equal(isLeaveRecordStatus({ signStatus: 3, signStatusName: '未签到' }, { leaveFlag: false }), false)
  })
})

describe('getTaskSignWindow', () => {
  it('respects server-returned signStartTime and signEndTime', () => {
    assert.equal(
      getTaskSignWindow('2026-07-24', '20:30:00', '22:00:00', new Date('2026-07-24T12:30:00Z')),
      'normal',
    )
    assert.equal(
      getTaskSignWindow('2026-07-24', '20:30:00', '22:00:00', new Date('2026-07-24T14:00:00Z')),
      'late',
    )
    assert.equal(
      getTaskSignWindow('2026-07-24', '20:30:00', '22:00:00', new Date('2026-07-24T15:30:01Z')),
      'closed',
    )
  })
})
