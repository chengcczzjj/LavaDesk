// Must stay the first import: moves LingyueDesk's data into LavaDesk's folder
// before electron-store or Chromium open it.
import { finishLegacyMigrationAfterReady } from './runtime/legacyDataMigration'
import { app, BrowserWindow, session } from 'electron'
import { mkdirSync, rmSync } from 'fs'
import { join } from 'path'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import { IPC } from '@shared/ipc-channels'
import { createMainWindow, getMainWindow } from './windows/mainWindow'
import { createWallpaperWindow } from './windows/wallpaperWindow'
import { createCanvasWindow } from './windows/canvasWindow'
import { normalizePersistedWallpaperDisplay } from './windows/displayLayout'
import { createTray } from './tray'
import { registerAppIpc, showMainWindow } from './ipc/appIpc'
import { registerWallpaperIpc, restoreWallpaper } from './ipc/wallpaperIpc'
import { registerWallpaperResourceIpc } from './ipc/wallpaperResourceIpc'
import { registerWidgetIpc, restoreWidgets } from './ipc/widgetIpc'
import { registerDesktopIconIpc } from './ipc/desktopIconIpc'
import { registerDataIpc } from './ipc/dataIpc'
import { registerFlowWallIpc } from './ipc/flowwallIpc'
import { handleLingyueDeepLink } from './services/flowwall-library'
import { LINGYUE_PROTOCOL, parseLingyueDeepLink } from '@shared/flowwall'
import { allowAssetRoot, registerAssetProtocol, registerAssetSchemePrivileged } from './protocols'
import { getRemoteWallpapersRoot, getUserWallpapersRoot } from './runtime/userDataPaths'
import { applyLaunchAtLoginPreference } from './services/launch-at-login-service'
import { initializeAutoUpdate } from './services/update-service'
import { enableWallpaperOwnerMode } from './services/wallpaper-owner-service'
import { initializeWallpaperResourceUpdates } from './services/wallpaper-resource-service'
import { getDockDiagnosticLogPath, logDockDiagnostic } from './runtime/diagnosticLog'
import { runDockLaunchSelfTest } from './runtime/dockLaunchSelfTest'

const BACKGROUND_NETWORK_INIT_DELAY_MS = 3_500

// 必须在 app.ready 之前注册
registerAssetSchemePrivileged()

// Chromium's native window-occlusion tracker marks the bottom-most transparent
// canvas and the WorkerW-embedded wallpaper windows as occluded whenever a
// maximised or full-screen app covers them, and does not reliably un-occlude
// them afterwards. That left stale input surfaces (lost pointerdown) and
// forced the always-on-top repairs that flash widgets over other apps.
if (process.platform === 'win32') {
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
}

// 开发模式下把 Chromium 会话缓存挪到临时目录，避免默认 profile 缓存权限冲突刷屏。
if (is.dev) {
  const sessionDataPath = join(app.getPath('temp'), 'LavaDesk', `electron-session-${process.pid}`)
  const diskCachePath = join(sessionDataPath, 'Cache')
  try {
    mkdirSync(diskCachePath, { recursive: true })
    app.setPath('sessionData', sessionDataPath)
    app.commandLine.appendSwitch('disk-cache-dir', diskCachePath)
    app.commandLine.appendSwitch('disable-gpu-shader-disk-cache')
    app.on('will-quit', () => {
      try {
        rmSync(sessionDataPath, { recursive: true, force: true })
      } catch {
        // ignore
      }
    })
  } catch (error) {
    console.warn('[startup] 开发缓存目录配置失败：', error)
  }
}

// 单实例
const gotTheLock = app.requestSingleInstanceLock()
if (!gotTheLock) {
  app.quit()
}

/**
 * lingyue:// links from the FlowWall site (or any page) open the online library
 * or offer a wallpaper download; the parser rejects everything else.
 */
function openDeepLink(argv: readonly string[]): boolean {
  const raw = argv.find((argument) => argument.startsWith(`${LINGYUE_PROTOCOL}://`))
  const link = raw ? parseLingyueDeepLink(raw) : null
  if (!link) return false
  showMainWindow({ activity: 'library', subPage: 'flowwall' })
  const win = getMainWindow()
  if (win) void handleLingyueDeepLink(link, win)
  return true
}

app.on('open-url', (event, url) => {
  event.preventDefault()
  if (app.isReady()) openDeepLink([url])
})

app.on('second-instance', (_event, argv) => {
  if (openDeepLink(argv)) return
  const main = getMainWindow() ?? createMainWindow()
  if (argv.includes('--lingyue-wallpaper-owner')) {
    enableWallpaperOwnerMode()
    const navigateToPublisher = () => main.webContents.send(IPC.APP_NAVIGATE, {
      activity: 'library',
      subPage: 'store',
    })
    main.webContents.once('did-finish-load', navigateToPublisher)
    main.webContents.reload()
  }
  if (main.isMinimized()) main.restore()
  main.show()
  main.focus()
})

app.whenReady().then(async () => {
  electronApp.setAppUserModelId('com.lavadesk.app')
  logDockDiagnostic('app.started', {
    version: app.getVersion(),
    packaged: app.isPackaged,
    logPath: getDockDiagnosticLogPath(),
  })

  await Promise.all([
    allowAssetRoot(app.isPackaged
      ? join(process.resourcesPath, 'assets', 'wallpaper')
      : join(__dirname, '../../assets/wallpaper')),
    allowAssetRoot(getUserWallpapersRoot()),
    allowAssetRoot(getRemoteWallpapersRoot()),
  ])
  registerAssetProtocol()

  // Default deny all unsolicited browser permissions in sandboxed renderers.
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false)
  })
  session.defaultSession.setPermissionCheckHandler(() => false)

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // 注册核心 IPC（无 SQLite / AI Agent 阻塞）
  registerAppIpc()
  registerWallpaperIpc()
  registerWallpaperResourceIpc()
  registerWidgetIpc()
  registerDesktopIconIpc()
  registerDataIpc()
  registerFlowWallIpc()
  if (app.isPackaged) app.setAsDefaultProtocolClient(LINGYUE_PROTOCOL)

  normalizePersistedWallpaperDisplay()

  // 创建核心桌面窗口与托盘 — canvas 先于 mainWindow 创建，确保透明合成正确
  createWallpaperWindow()
  createCanvasWindow()
  createTray()
  applyLaunchAtLoginPreference()

  if (process.argv.includes('--lingyue-wallpaper-owner')) {
    createMainWindow({ activity: 'library', subPage: 'store' })
  }

  // 优先恢复壁纸与组件首帧，网络更新检查延后到后台空闲阶段执行
  await restoreWallpaper()
  await restoreWidgets()
  void finishLegacyMigrationAfterReady()
  openDeepLink(process.argv)

  setTimeout(() => {
    initializeAutoUpdate()
    initializeWallpaperResourceUpdates()
  }, BACKGROUND_NETWORK_INIT_DELAY_MS)

  if (is.dev && process.env.LINGYUE_DOCK_SELF_TEST) {
    const rounds = Math.max(1, Math.min(10, Number(process.env.LINGYUE_DOCK_SELF_TEST_ROUNDS) || 3))
    const initialDelayMs = Math.max(500, Math.min(60_000, Number(process.env.LINGYUE_DOCK_SELF_TEST_DELAY_MS) || 2_500))
    void runDockLaunchSelfTest(process.env.LINGYUE_DOCK_SELF_TEST, rounds, initialDelayMs)
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow()
    }
  })
})

// 关闭主界面不退出应用（壁纸/画布/托盘仍在运行）
app.on('window-all-closed', () => {
  // 桌面壁纸与小组件工具保持后台托盘常驻，仅在显式调用 app.quit() 时退出。
})
