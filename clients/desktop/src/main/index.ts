import { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain } from 'electron'
import path from 'node:path'
import { registerCheckInIpc } from './ipc/checkin'
import { registerOpenIdIpc } from './ipc/openid'
import { registerSettingsIpc } from './ipc/settings'
import { startScheduler, stopScheduler } from './services/scheduler'
import { captureEvents, stopCapture } from './services/openid-capture'
import { getSettings } from './services/persistence'
import { getIconPath } from './services/app-icon'
import { IPC, CaptureProgressEvent } from '../shared/ipc-channels'

const gotTheLock = app.requestSingleInstanceLock()

if (!gotTheLock) {
  app.quit()
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  } else {
    createWindow()
  }
})

let isQuitting = false
let captureEventsRegistered = false
let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null

function getDistPath(...segments: string[]): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, ...segments)
  }
  return path.join(app.getAppPath(), 'dist', ...segments)
}

function getPreloadPath(): string {
  return path.join(app.getAppPath(), 'dist', 'preload', 'index.cjs')
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 750,
    minWidth: 900,
    minHeight: 620,
    frame: false,
    transparent: false,
    backgroundColor: '#08080f',
    titleBarStyle: 'hidden',
    icon: getIconPath(),
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
    show: false,
  })

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else {
    mainWindow.loadFile(getDistPath('renderer', 'index.html'))
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

}

function createTray(): void {
  const icon = nativeImage.createFromPath(getIconPath())
  tray = new Tray(icon)
  const contextMenu = Menu.buildFromTemplate([
    {
      label: '显示窗口', click: () => {
        if (mainWindow) {
          mainWindow.show()
          mainWindow.focus()
        } else {
          createWindow()
        }
      },
    },
    {
      label: '退出', click: () => {
        isQuitting = true
        tray?.destroy()
        tray = null
        app.quit()
      },
    },
  ])
  tray.setToolTip('CSUFT Safe Checkin')
  tray.setContextMenu(contextMenu)
  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show()
      mainWindow.focus()
    } else {
      createWindow()
    }
  })
}

function registerIpc(): void {
  registerCheckInIpc(() => mainWindow)
  registerOpenIdIpc()
  registerSettingsIpc()
}

function registerCaptureEvents(): void {
  if (captureEventsRegistered) return
  captureEventsRegistered = true

  captureEvents.on('progress', (event: CaptureProgressEvent) => {
    mainWindow?.webContents.send(IPC.EVENT_CAPTURE_PROGRESS, event)
  })
}

function setupWindowControls(): void {
  ipcMain.handle('window:minimize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    console.log('[Main] window:minimize invoked, win=', !!win)
    if (win) {
      win.minimize()
      console.log('[Main] minimize() called successfully')
    }
  })

  ipcMain.handle('window:maximize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    console.log('[Main] window:maximize invoked, win=', !!win, 'isMaximized=', win?.isMaximized())
    if (win) {
      if (win.isMaximized()) {
        win.unmaximize()
      } else {
        win.maximize()
      }
      console.log('[Main] maximize/unmaximize called successfully')
    }
  })

  ipcMain.handle('window:close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    console.log('[Main] window:close invoked, win=', !!win)
    if (win) {
      win.close()
      console.log('[Main] close() called successfully')
    }
  })

  ipcMain.handle('window:isMaximized', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    console.log('[Main] window:isMaximized invoked, win=', !!win)
    return win?.isMaximized() ?? false
  })
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.safe-dorm.app')

  // Sync auto-launch state with system
  const settings = getSettings()
  const systemLoginSettings = app.getLoginItemSettings()
  if (settings.autoLaunch !== systemLoginSettings.openAtLogin) {
    app.setLoginItemSettings({ openAtLogin: settings.autoLaunch })
  }

  createWindow()
  createTray()
  registerIpc()
  registerCaptureEvents()
  setupWindowControls()
  startScheduler()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    } else {
      mainWindow?.show()
    }
  })
})

// Listen for maximize/unmaximize to notify renderer
app.on('browser-window-created', (_, window) => {
  window.on('maximize', () => {
    mainWindow?.webContents.send('window:maximize-change', true)
  })
  window.on('unmaximize', () => {
    mainWindow?.webContents.send('window:maximize-change', false)
  })
})

app.on('window-all-closed', () => {
  const settings = getSettings()
  if (settings.minimizeToTray && tray && !isQuitting) {
    return
  }

  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  isQuitting = true
  stopScheduler()
  stopCapture()
})
