import { app } from 'electron'
import path from 'node:path'

export function getIconPath(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'resources', 'icon.ico')
  }
  return path.join(app.getAppPath(), 'resources', 'icon.ico')
}
