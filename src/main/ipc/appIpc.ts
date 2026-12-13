import { app, BrowserWindow, desktopCapturer, ipcMain, screen, shell } from 'electron'
import { spawn } from 'child_process'
import { promises as fs } from 'fs'
import { join } from 'path'
import { IPC } from '@shared/ipc-channels'
import { getMainWindow, createMainWindow } from '../windows/mainWindow'
import type { MainWindowNavTarget } from '../windows/mainWindow'
import { assertTrustedIpcSender, isTrustedIpcSender } from './ipcSecurity'
import { getLaunchAtLoginStatus, setLaunchAtLoginEnabled } from '../services/launch-at-login-service'
import { checkForAppUpdates, downloadAppUpdate, getAppUpdateStatus, installDownloadedUpdate } from '../services/update-service'
import { toggleWindowsDesktop } from '../windows/windowsDesktop'
import { logDockDiagnostic } from '../runtime/diagnosticLog'
import { sampleSystemStats } from '../services/system-stats'
import { getLavaNotesStatus, openLavaNotes, openLavaNotesDownload } from '../services/lavanotes-service'
import type { LavaNotesCommand } from '@shared/types'

const LAVANOTES_COMMANDS: readonly LavaNotesCommand[] = ['new', 'open', 'manager']

async function capturePrimaryScreenFallback(): Promise<{ ok: boolean; file?: string; error?: string }> {
  try {
    const primary = screen.getPrimaryDisplay()
    const width = Math.max(1, Math.round(primary.size.width * primary.scaleFactor))
    const height = Math.max(1, Math.round(primary.size.height * primary.scaleFactor))
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width, height },
    })
    const source = sources.find((item) => item.display_id === String(primary.id)) ?? sources[0]
    if (!source || source.thumbnail.isEmpty()) {
      return { ok: false, error: '未获取到屏幕画面' }
    }
    const dir = join(app.getPath('pictures'), 'LavaDeskScreenshots')
    await fs.mkdir(dir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const file = join(dir, `screenshot-${stamp}.png`)
    await fs.writeFile(file, source.thumbnail.toPNG())
    return { ok: true, file }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '截图失败' }
  }
}

export function showMainWindow(target?: MainWindowNavTarget): void {
  const win = getMainWindow() ?? createMainWindow(target)
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  if (!target || win.webContents.isDestroyed()) return

  const sendNavigate = (): void => {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(IPC.APP_NAVIGATE, target)
  }
  if (win.webContents.isLoading()) {
    win.webContents.once('did-finish-load', sendNavigate)
  } else {
    sendNavigate()
  }
}

export function registerAppIpc(): void {
  ipcMain.handle(IPC.APP_GET_VERSION, (event) => { assertTrustedIpcSender(event, ['main']); return app.getVersion() })
  ipcMain.handle(IPC.APP_GET_LAUNCH_AT_LOGIN, (event) => {
    assertTrustedIpcSender(event, ['main'])
    return getLaunchAtLoginStatus()
  })
  ipcMain.handle(IPC.APP_SET_LAUNCH_AT_LOGIN, (event, enabled: boolean) => {
    assertTrustedIpcSender(event, ['main'])
    return setLaunchAtLoginEnabled(enabled === true)
  })
  ipcMain.handle(IPC.APP_UPDATE_GET_STATUS, (event) => {
    assertTrustedIpcSender(event, ['main'])
    return getAppUpdateStatus()
  })
  ipcMain.handle(IPC.APP_UPDATE_CHECK, (event) => {
    assertTrustedIpcSender(event, ['main'])
    return checkForAppUpdates()
  })
  ipcMain.handle(IPC.APP_UPDATE_DOWNLOAD, (event) => {
    assertTrustedIpcSender(event, ['main'])
    return downloadAppUpdate()
  })
  ipcMain.handle(IPC.APP_UPDATE_INSTALL, (event) => {
    assertTrustedIpcSender(event, ['main'])
    return installDownloadedUpdate()
  })
  ipcMain.handle(IPC.LAVANOTES_STATUS, (event) => {
    assertTrustedIpcSender(event, ['main'])
    return getLavaNotesStatus()
  })
  ipcMain.handle(IPC.LAVANOTES_OPEN, async (event, command: unknown) => {
    assertTrustedIpcSender(event, ['main', 'canvas'])
    if (!LAVANOTES_COMMANDS.includes(command as LavaNotesCommand)) throw new Error('invalid LavaNotes command')
    const result = await openLavaNotes(command as LavaNotesCommand)
    if (!result.installed && isTrustedIpcSender(event, ['canvas'])) {
      showMainWindow({ activity: 'widgets', subPage: 'widgets-tasks' })
    }
    return result
  })
  ipcMain.handle(IPC.LAVANOTES_DOWNLOAD, async (event) => {
    assertTrustedIpcSender(event, ['main'])
    await openLavaNotesDownload()
    return true
  })
  ipcMain.on(IPC.APP_QUIT, (event) => { assertTrustedIpcSender(event, ['main']); app.quit() })
  ipcMain.on(IPC.APP_SHOW_MAIN, (event) => {
    assertTrustedIpcSender(event, ['main'])
    showMainWindow()
  })
  ipcMain.handle(IPC.APP_OPEN_SETTINGS, async (event) => {
    assertTrustedIpcSender(event, ['main', 'canvas'])
    await shell.openExternal('ms-settings:')
    return true
  })
  ipcMain.handle(IPC.APP_OPEN_EXPLORER, async (event) => {
    assertTrustedIpcSender(event, ['main', 'canvas'])
    const error = await shell.openPath(app.getPath('home'))
    return !error
  })
  ipcMain.handle(IPC.APP_OPEN_RECYCLE_BIN, (event) => {
    assertTrustedIpcSender(event, ['main', 'canvas'])
    if (process.platform !== 'win32') return false
    try {
      const child = spawn('explorer.exe', ['shell:RecycleBinFolder'], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      })
      child.unref()
      return true
    } catch {
      return false
    }
  })
  ipcMain.handle(IPC.APP_SCREEN_SNIP, async (event) => {
    assertTrustedIpcSender(event, ['canvas'])
    if (process.platform === 'win32') {
      try {
        await shell.openExternal('ms-screenclip:')
        return { ok: true, mode: 'snip' as const }
      } catch {
        // Older Windows builds without Snip & Sketch fall back to a saved capture.
      }
    }
    const result = await capturePrimaryScreenFallback()
    if (!result.ok || !result.file) return { ok: false, mode: 'saved' as const, error: result.error ?? '截图失败' }
    shell.showItemInFolder(result.file)
    return { ok: true, mode: 'saved' as const }
  })
  ipcMain.handle(IPC.SYSTEM_STATS, (event) => {
    assertTrustedIpcSender(event, ['canvas', 'main'])
    return sampleSystemStats()
  })
  ipcMain.handle(IPC.APP_SHOW_DESKTOP, (event) => {
    assertTrustedIpcSender(event, ['main', 'canvas'])
    const ok = toggleWindowsDesktop()
    logDockDiagnostic('desktop.toggle-requested', { ok, method: 'send-input-win-d' })
    return ok
  })

  ipcMain.on(IPC.WIN_MINIMIZE, (e) => {
    assertTrustedIpcSender(e, ['main'])
    BrowserWindow.fromWebContents(e.sender)?.minimize()
  })
  ipcMain.on(IPC.WIN_MAXIMIZE_TOGGLE, (e) => {
    assertTrustedIpcSender(e, ['main'])
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win) return
    if (win.isMaximized()) {
      win.unmaximize()
    } else {
      win.maximize()
    }
  })
  ipcMain.on(IPC.WIN_CLOSE, (e) => {
    assertTrustedIpcSender(e, ['main'])
    BrowserWindow.fromWebContents(e.sender)?.close()
  })
}
