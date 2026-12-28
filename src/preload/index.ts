import { contextBridge, ipcRenderer } from 'electron'
import { IPC, CheckInProgressEvent, CaptureProgressEvent } from '../shared/ipc-channels'
import type { SavedOpenId, ScheduleConfig, AppSettings, CheckInHistory, CheckInResult } from '../shared/types'

const electronAPI = {
  // OpenId
  openId: {
    list: (): Promise<SavedOpenId[]> => ipcRenderer.invoke(IPC.OPENID_LIST),
    save: (data: SavedOpenId): Promise<{ success: boolean }> => ipcRenderer.invoke(IPC.OPENID_SAVE, data),
    delete: (id: string): Promise<{ success: boolean }> => ipcRenderer.invoke(IPC.OPENID_DELETE, id),
    validate: (openId: string): Promise<{
      valid: boolean; userName?: string; accountNo?: string; schoolName?: string; error?: string
    }> => ipcRenderer.invoke(IPC.OPENID_VALIDATE, openId),
    captureStart: (): Promise<{ success: boolean }> => ipcRenderer.invoke(IPC.OPENID_CAPTURE_START),
    captureStop: (): Promise<{ success: boolean }> => ipcRenderer.invoke(IPC.OPENID_CAPTURE_STOP),
    capturePanel: (): Promise<{ success: boolean }> => ipcRenderer.invoke(IPC.OPENID_CAPTURE_PANEL),
    openCertPage: (): Promise<{ success: boolean }> => ipcRenderer.invoke(IPC.OPENID_OPEN_CERT_PAGE),
    onCaptureProgress: (callback: (event: CaptureProgressEvent) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, data: CaptureProgressEvent) => callback(data)
      ipcRenderer.on(IPC.EVENT_CAPTURE_PROGRESS, handler)
      return () => ipcRenderer.removeListener(IPC.EVENT_CAPTURE_PROGRESS, handler)
    },
  },

  // Check-in
  checkIn: {
    execute: (openIds: string[]): Promise<{ success: boolean; results?: CheckInResult[]; message?: string }> =>
      ipcRenderer.invoke(IPC.CHECKIN_EXECUTE, openIds),
    cancel: (): Promise<{ success: boolean }> => ipcRenderer.invoke(IPC.CHECKIN_CANCEL),
    status: (): Promise<{ isRunning: boolean }> => ipcRenderer.invoke(IPC.CHECKIN_STATUS),
    onProgress: (callback: (event: CheckInProgressEvent) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, data: CheckInProgressEvent) => callback(data)
      ipcRenderer.on(IPC.EVENT_CHECKIN_PROGRESS, handler)
      return () => ipcRenderer.removeListener(IPC.EVENT_CHECKIN_PROGRESS, handler)
    },
  },

  // Schedule
  schedule: {
    get: (): Promise<ScheduleConfig> => ipcRenderer.invoke(IPC.SCHEDULE_GET),
    set: (config: Partial<ScheduleConfig>): Promise<{ success: boolean }> => ipcRenderer.invoke(IPC.SCHEDULE_SET, config),
  },

  // Settings
  settings: {
    getAll: (): Promise<{ settings: AppSettings; schedule: ScheduleConfig; schedulerStatus: { enabled: boolean; nextRunAt: string | null } }> =>
      ipcRenderer.invoke(IPC.SETTINGS_GET_ALL),
    set: (data: { settings?: Partial<AppSettings>; schedule?: Partial<ScheduleConfig> }): Promise<{ success: boolean }> =>
      ipcRenderer.invoke(IPC.SETTINGS_SET, data),
  },

  // History
  history: {
    list: (): Promise<CheckInHistory[]> => ipcRenderer.invoke(IPC.HISTORY_LIST),
    clear: (): Promise<{ success: boolean }> => ipcRenderer.invoke(IPC.HISTORY_CLEAR),
  },

  // Window controls
  platform: process.platform,
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    maximize: () => ipcRenderer.invoke('window:maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: (): Promise<boolean> => ipcRenderer.invoke('window:isMaximized'),
    onMaximizeChange: (callback: (isMaximized: boolean) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, isMaximized: boolean) => callback(isMaximized)
      ipcRenderer.on('window:maximize-change', handler)
      return () => ipcRenderer.removeListener('window:maximize-change', handler)
    },
  },
}

contextBridge.exposeInMainWorld('electronAPI', electronAPI)

export type ElectronAPI = typeof electronAPI
