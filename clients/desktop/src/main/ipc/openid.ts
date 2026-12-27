import { ipcMain } from 'electron'
import { IPC } from '../../shared/ipc-channels'
import * as persistence from '../services/persistence'
import * as captureService from '../services/openid-capture'
import type { SavedOpenId } from '../../shared/types'

export function registerOpenIdIpc(): void {
  ipcMain.handle(IPC.OPENID_LIST, async () => {
    return persistence.getOpenIds()
  })

  ipcMain.handle(IPC.OPENID_SAVE, async (_event, data: SavedOpenId) => {
    persistence.saveOpenId(data)
    return { success: true }
  })

  ipcMain.handle(IPC.OPENID_DELETE, async (_event, id: string) => {
    persistence.deleteOpenId(id)
    return { success: true }
  })

  ipcMain.handle(IPC.OPENID_VALIDATE, async (_event, openId: string) => {
    return captureService.validateOpenId(openId)
  })

  ipcMain.handle(IPC.OPENID_CAPTURE_START, async () => {
    await captureService.startCapture()
    return { success: true }
  })

  ipcMain.handle(IPC.OPENID_CAPTURE_STOP, async () => {
    await captureService.stopCapture()
    return { success: true }
  })

  ipcMain.handle(IPC.OPENID_CAPTURE_PANEL, async () => {
    await captureService.startPanel()
    return { success: true }
  })

  ipcMain.handle(IPC.OPENID_OPEN_CERT_PAGE, async () => {
    captureService.openCertPage()
    return { success: true }
  })
}
