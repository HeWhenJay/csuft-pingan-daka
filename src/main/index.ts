import { app, BrowserWindow, Tray, Menu, ipcMain } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { registerCheckInIpc } from './ipc/checkin'
import { registerOpenIdIpc } from './ipc/openid'
import { registerSettingsIpc } from './ipc/settings'
import { startScheduler, stopScheduler } from './services/scheduler'
import { captureEvents, stopCapture } from './services/openid-capture'
import { getSettings } from './services/persistence'
import { getIconPath, getTrayIcon } from './services/app-icon'
import { IPC, CaptureProgressEvent } from '../shared/ipc-channels'

const gotTheLock = app.requestSingleInstanceLock()

let isQuitting = false
let quitCleanupDone = false
let captureEventsRegistered = false
let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null

if (!gotTheLock) {
  app.quit()
}

function getDistPath(...segments: string[]): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, ...segments)
  }
  return path.join(app.getAppPath(), 'dist', ...segments)
}

function getPreloadPath(): string {
  const candidates = [
    getDistPath('preload', 'index.cjs'),
    path.join(app.getAppPath(), 'dist', 'preload', 'index.cjs'),
  ]
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate
    }
  }
  return candidates[0]
}

function createWindow(): void {
  const isMac = process.platform === 'darwin'
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 750,
    minWidth: 900,
    minHeight: 620,
    ...(isMac
      ? {
          titleBarStyle: 'hiddenInset' as const,
          trafficLightPosition: { x: 14, y: 12 },
        }
      : {
          frame: false,
          titleBarStyle: 'hidden' as const,
        }),
    transparent: false,
    backgroundColor: '#08080f',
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
  const icon = getTrayIcon()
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

function setupMacApplicationMenu(): void {
  if (process.platform !== 'darwin') return
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        { role: 'about', label: '关于 平安打卡' },
        { type: 'separator' },
        { role: 'hide', label: '隐藏窗口' },
        { role: 'hideOthers', label: '隐藏其他' },
        { role: 'unhide', label: '全部显示' },
        { type: 'separator' },
        { role: 'quit', label: '退出' },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize', label: '最小化' },
        { role: 'close', label: '关闭窗口' },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

if (gotTheLock) {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
    } else {
      createWindow()
    }
  })

  app.whenReady().then(() => {
    if (process.platform === 'win32') {
      app.setAppUserModelId('com.safe-dorm.app')
    }
    setupMacApplicationMenu()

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

  app.on('before-quit', (event) => {
    isQuitting = true
    if (quitCleanupDone) return
    event.preventDefault()
    stopScheduler()
    Promise.race([
      stopCapture().catch(() => { /* best effort on shutdown */ }),
      new Promise<void>((resolve) => setTimeout(resolve, 3000)),
    ]).finally(() => {
      quitCleanupDone = true
      app.quit()
    })
  })
}
