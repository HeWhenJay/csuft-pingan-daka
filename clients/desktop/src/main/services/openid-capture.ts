/**
 * OpenId 抓取服务
 *
 * 自 v2.0 起改用 mitmweb 代理抓包方案。
 * 旧的 Frida/WMPFDebugger 方案已弃用。
 * 实际抓取逻辑委托给 mitm-capture.ts。
 */

export { captureEvents, startCapture, stopCapture, startPanel, openCertPage, getCaptureStatus } from './mitm-capture'

import unsafeDorm from '../lib/unsafe-dorm'

export async function validateOpenId(openId: string): Promise<{
  valid: boolean
  userName?: string
  accountNo?: string
  schoolName?: string
  error?: string
}> {
  try {
    const App = new unsafeDorm({ openId })
    const result = await App.signInWithOpenId()
    return {
      valid: true,
      userName: result.userName,
      accountNo: result.accountNo,
      schoolName: result.schoolName,
    }
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : String(err),
    }
  }
}
