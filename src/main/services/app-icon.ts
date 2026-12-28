import { app, nativeImage } from 'electron'
import path from 'node:path'

export function getIconPath(): string {
  const iconFile = process.platform === 'darwin' ? 'icon.png' : 'icon.ico'
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'resources', iconFile)
  }
  return path.join(app.getAppPath(), 'resources', iconFile)
}

export function getTrayIcon(): Electron.NativeImage {
  const image = nativeImage.createFromPath(getIconPath())
  if (process.platform === 'darwin') {
    return image.resize({ width: 18, height: 18 })
  }
  return image
}
