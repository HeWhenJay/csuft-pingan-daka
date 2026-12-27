import { ipcMain, app } from 'electron'
import { IPC } from '../../shared/ipc-channels'
import * as persistence from '../services/persistence'
import { restartScheduler, getSchedulerStatus } from '../services/scheduler'
import type { AppSettings, ScheduleConfig } from '../../shared/types'

export function registerSettingsIpc(): void {
  ipcMain.handle(IPC.SETTINGS_GET_ALL, async () => {
    return {
      settings: persistence.getSettings(),
      schedule: persistence.getSchedule(),
      schedulerStatus: getSchedulerStatus(),
    }
  })

  ipcMain.handle(IPC.SETTINGS_SET, async (_event, data: { settings?: Partial<AppSettings>; schedule?: Partial<ScheduleConfig> }) => {
    if (data.settings) {
      persistence.setSettings(data.settings)
      if ('autoLaunch' in data.settings) {
        app.setLoginItemSettings({ openAtLogin: data.settings.autoLaunch })
      }
    }
    if (data.schedule) {
      const current = persistence.getSchedule()
      persistence.setSchedule({ ...current, ...data.schedule })
      restartScheduler()
    }
    return { success: true }
  })

  ipcMain.handle(IPC.SCHEDULE_GET, async () => {
    return persistence.getSchedule()
  })

  ipcMain.handle(IPC.SCHEDULE_SET, async (_event, config: Partial<ScheduleConfig>) => {
    const current = persistence.getSchedule()
    persistence.setSchedule({ ...current, ...config })
    restartScheduler()
    return { success: true }
  })

  ipcMain.handle(IPC.HISTORY_LIST, async () => {
    return persistence.getHistory()
  })

  ipcMain.handle(IPC.HISTORY_CLEAR, async () => {
    persistence.clearHistory()
    return { success: true }
  })
}
