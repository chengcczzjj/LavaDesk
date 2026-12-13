import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { IPC } from '@shared/ipc-channels'
import type { FlowWallDownload, FlowWallViewState } from '@shared/flowwall'
import type {
  WallpaperApplyTarget,
  WallpaperItem,
  WallpaperSettings,
  WallpaperResourceCatalog,
  WallpaperResourceProgress,
  WallpaperResourceActionResult,
  WallpaperOwnerStatus,
  WallpaperOwnerConfigInput,
  WallpaperPublishInput,
  WallpaperPublishProgress,
  WallpaperPublishResult,
  WallpaperDisplayMode,
  WallpaperDisplaySettings,
  WidgetInstance,
  GlassMaterial,
  NewsItem,
  StockItem,
  StockSymbol,
  WeatherSnapshot,
  ApiEndpointMeta,
  AppUpdateStatus,
  LaunchAtLoginStatus,
  LavaNotesCommand,
  LavaNotesStatus,
} from '@shared/types'

const api = {
  app: {
    getVersion: (): Promise<string> => ipcRenderer.invoke(IPC.APP_GET_VERSION),
    getLaunchAtLogin: (): Promise<LaunchAtLoginStatus> => ipcRenderer.invoke(IPC.APP_GET_LAUNCH_AT_LOGIN),
    setLaunchAtLogin: (enabled: boolean): Promise<LaunchAtLoginStatus> =>
      ipcRenderer.invoke(IPC.APP_SET_LAUNCH_AT_LOGIN, enabled),
    getUpdateStatus: (): Promise<AppUpdateStatus> => ipcRenderer.invoke(IPC.APP_UPDATE_GET_STATUS),
    checkForUpdates: (): Promise<AppUpdateStatus> => ipcRenderer.invoke(IPC.APP_UPDATE_CHECK),
    downloadUpdate: (): Promise<AppUpdateStatus> => ipcRenderer.invoke(IPC.APP_UPDATE_DOWNLOAD),
    installUpdate: (): Promise<boolean> => ipcRenderer.invoke(IPC.APP_UPDATE_INSTALL),
    onUpdateStateChanged: (cb: (status: AppUpdateStatus) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, status: AppUpdateStatus) => cb(status)
      ipcRenderer.on(IPC.APP_UPDATE_STATE_CHANGED, handler)
      return () => ipcRenderer.off(IPC.APP_UPDATE_STATE_CHANGED, handler)
    },
    quit: (): void => ipcRenderer.send(IPC.APP_QUIT),
    onNavigate: (cb: (target: { activity: string; subPage?: string }) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, target: { activity: string; subPage?: string }) => cb(target)
      ipcRenderer.on(IPC.APP_NAVIGATE, handler)
      return () => ipcRenderer.off(IPC.APP_NAVIGATE, handler)
    },
  },
  /** Sticky notes live in the separate LavaNotes app. */
  lavanotes: {
    status: (): Promise<LavaNotesStatus> => ipcRenderer.invoke(IPC.LAVANOTES_STATUS),
    open: (command: LavaNotesCommand): Promise<LavaNotesStatus & { opened: boolean }> =>
      ipcRenderer.invoke(IPC.LAVANOTES_OPEN, command),
    download: (): Promise<boolean> => ipcRenderer.invoke(IPC.LAVANOTES_DOWNLOAD),
  },
  utils: {
    getFilePath: (file: File): string | undefined => {
      try {
        return webUtils.getPathForFile(file)
      } catch {
        return undefined
      }
    },
  },
  window: {
    minimize: () => ipcRenderer.send(IPC.WIN_MINIMIZE),
    maximizeToggle: () => ipcRenderer.send(IPC.WIN_MAXIMIZE_TOGGLE),
    close: () => ipcRenderer.send(IPC.WIN_CLOSE),
  },
  wallpaper: {
    list: (): Promise<WallpaperItem[]> => ipcRenderer.invoke(IPC.WALLPAPER_LIST),
    getCurrent: () => ipcRenderer.invoke(IPC.WALLPAPER_GET_CURRENT),
    apply: (item: WallpaperItem, target: WallpaperApplyTarget = 'current'): Promise<boolean> =>
      ipcRenderer.invoke(IPC.WALLPAPER_APPLY, item, target),
    pickFile: (): Promise<WallpaperItem | null> => ipcRenderer.invoke(IPC.WALLPAPER_PICK_FILE),
    grantPreview: (filePath: string): Promise<boolean> =>
      ipcRenderer.invoke(IPC.WALLPAPER_GRANT_PREVIEW, filePath),
    attachStatus: (): Promise<boolean> => ipcRenderer.invoke(IPC.WALLPAPER_ATTACH_STATUS),
    saveSettings: (wallpaperId: string, settings: WallpaperSettings): Promise<boolean> =>
      ipcRenderer.invoke(IPC.WALLPAPER_SAVE_SETTINGS, wallpaperId, settings),
    updateSetting: (wallpaperId: string, key: keyof WallpaperSettings, value: unknown): Promise<boolean> =>
      ipcRenderer.invoke(IPC.WALLPAPER_UPDATE_SETTING, wallpaperId, key, value),
    getDisplaySettings: (): Promise<WallpaperDisplaySettings> =>
      ipcRenderer.invoke(IPC.WALLPAPER_DISPLAY_GET_SETTINGS),
    setDisplayMode: (mode: WallpaperDisplayMode): Promise<WallpaperDisplaySettings> =>
      ipcRenderer.invoke(IPC.WALLPAPER_DISPLAY_SET_MODE, mode),
    setDisplayAssignment: (displayId: number, wallpaperId: string | null): Promise<WallpaperDisplaySettings> =>
      ipcRenderer.invoke(IPC.WALLPAPER_DISPLAY_SET_ASSIGNMENT, displayId, wallpaperId),
    onDisplaySettingsChanged: (cb: () => void): (() => void) => {
      const handler = () => cb()
      ipcRenderer.on(IPC.WALLPAPER_DISPLAY_LAYOUT_CHANGED, handler)
      return () => ipcRenderer.off(IPC.WALLPAPER_DISPLAY_LAYOUT_CHANGED, handler)
    },
    import: (
      filePath: string,
      meta: { name: string; desc: string; author: string; contact: string }
    ): Promise<{ ok: boolean; item?: WallpaperItem; error?: string }> =>
      ipcRenderer.invoke(IPC.WALLPAPER_IMPORT, filePath, meta),
    remove: (wallpaperId: string): Promise<WallpaperResourceActionResult> =>
      ipcRenderer.invoke(IPC.WALLPAPER_REMOVE, wallpaperId),
    getResourceCatalog: (): Promise<WallpaperResourceCatalog> =>
      ipcRenderer.invoke(IPC.WALLPAPER_RESOURCE_CATALOG),
    refreshResourceCatalog: (): Promise<WallpaperResourceCatalog> =>
      ipcRenderer.invoke(IPC.WALLPAPER_RESOURCE_REFRESH),
    installResource: (resourceId: string): Promise<WallpaperResourceActionResult> =>
      ipcRenderer.invoke(IPC.WALLPAPER_RESOURCE_INSTALL, resourceId),
    removeResource: (resourceId: string): Promise<WallpaperResourceActionResult> =>
      ipcRenderer.invoke(IPC.WALLPAPER_RESOURCE_REMOVE, resourceId),
    onResourceProgress: (cb: (progress: WallpaperResourceProgress) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, progress: WallpaperResourceProgress) => cb(progress)
      ipcRenderer.on(IPC.WALLPAPER_RESOURCE_PROGRESS, handler)
      return () => ipcRenderer.off(IPC.WALLPAPER_RESOURCE_PROGRESS, handler)
    },
    onResourceCatalogChanged: (cb: () => void): (() => void) => {
      const handler = () => cb()
      ipcRenderer.on(IPC.WALLPAPER_RESOURCE_CATALOG_CHANGED, handler)
      return () => ipcRenderer.off(IPC.WALLPAPER_RESOURCE_CATALOG_CHANGED, handler)
    },
    getOwnerStatus: (): Promise<WallpaperOwnerStatus> =>
      ipcRenderer.invoke(IPC.WALLPAPER_OWNER_STATUS),
    configureOwner: (input: WallpaperOwnerConfigInput): Promise<WallpaperOwnerStatus> =>
      ipcRenderer.invoke(IPC.WALLPAPER_OWNER_CONFIGURE, input),
    clearOwnerCredentials: (): Promise<WallpaperOwnerStatus> =>
      ipcRenderer.invoke(IPC.WALLPAPER_OWNER_CLEAR_CREDENTIALS),
    publishResource: (input: WallpaperPublishInput): Promise<WallpaperPublishResult> =>
      ipcRenderer.invoke(IPC.WALLPAPER_OWNER_PUBLISH, input),
    onPublishProgress: (cb: (progress: WallpaperPublishProgress) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, progress: WallpaperPublishProgress) => cb(progress)
      ipcRenderer.on(IPC.WALLPAPER_OWNER_PUBLISH_PROGRESS, handler)
      return () => ipcRenderer.off(IPC.WALLPAPER_OWNER_PUBLISH_PROGRESS, handler)
    },
  },
  /** FlowWall 在线壁纸站：嵌入视图由主进程叠放在页面占位区域上。 */
  flowwall: {
    attach: (bounds: { x: number; y: number; width: number; height: number }): Promise<FlowWallViewState> =>
      ipcRenderer.invoke(IPC.FLOWWALL_ATTACH, bounds),
    detach: (): void => ipcRenderer.send(IPC.FLOWWALL_DETACH),
    navigate: (action: 'back' | 'forward' | 'reload' | 'home' | 'stop' | { url: string }): Promise<FlowWallViewState> =>
      ipcRenderer.invoke(IPC.FLOWWALL_NAVIGATE, action),
    openExternal: (): Promise<boolean> => ipcRenderer.invoke(IPC.FLOWWALL_OPEN_EXTERNAL),
    getState: (): Promise<{ view: FlowWallViewState; downloads: FlowWallDownload[] }> =>
      ipcRenderer.invoke(IPC.FLOWWALL_GET_STATE),
    cancelDownload: (id: string): Promise<boolean> => ipcRenderer.invoke(IPC.FLOWWALL_CANCEL_DOWNLOAD, id),
    clearDownloads: (): Promise<FlowWallDownload[]> => ipcRenderer.invoke(IPC.FLOWWALL_CLEAR_DOWNLOADS),
    onViewState: (cb: (state: FlowWallViewState) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, state: FlowWallViewState) => cb(state)
      ipcRenderer.on(IPC.FLOWWALL_VIEW_STATE, handler)
      return () => ipcRenderer.off(IPC.FLOWWALL_VIEW_STATE, handler)
    },
    onDownloadChanged: (cb: (download: FlowWallDownload) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, download: FlowWallDownload) => cb(download)
      ipcRenderer.on(IPC.FLOWWALL_DOWNLOAD_CHANGED, handler)
      return () => ipcRenderer.off(IPC.FLOWWALL_DOWNLOAD_CHANGED, handler)
    },
  },
  widget: {
    list: (): Promise<WidgetInstance[]> => ipcRenderer.invoke(IPC.WIDGET_LIST),
    add: (w: WidgetInstance) => ipcRenderer.invoke(IPC.WIDGET_ADD, w),
    remove: (id: string) => ipcRenderer.invoke(IPC.WIDGET_REMOVE, id),
    update: (w: WidgetInstance) => ipcRenderer.invoke(IPC.WIDGET_UPDATE, w),
    updateConfig: (id: string, config: Record<string, unknown>) =>
      ipcRenderer.invoke(IPC.WIDGET_UPDATE_CONFIG, id, config),
    saveConfig: (): Promise<boolean> => ipcRenderer.invoke(IPC.WIDGET_CONFIG_SAVE),
    loadConfig: (wallpaperId: string): Promise<boolean> =>
      ipcRenderer.invoke(IPC.WIDGET_CONFIG_LOAD, wallpaperId),
    getGlassMaterial: (): Promise<GlassMaterial> =>
      ipcRenderer.invoke(IPC.WIDGET_GET_GLASS_MATERIAL),
    setGlassMaterial: (material: GlassMaterial): Promise<GlassMaterial> =>
      ipcRenderer.invoke(IPC.WIDGET_SET_GLASS_MATERIAL, material),
    onGlassMaterialChanged: (cb: (material: GlassMaterial) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, material: GlassMaterial) => cb(material)
      ipcRenderer.on(IPC.WIDGET_GLASS_MATERIAL_CHANGED, handler)
      return () => ipcRenderer.off(IPC.WIDGET_GLASS_MATERIAL_CHANGED, handler)
    },
  },
  data: {
    fetchNews: (source: string, maxItems: number): Promise<NewsItem[]> =>
      ipcRenderer.invoke(IPC.DATA_FETCH_NEWS, source, maxItems),
    fetchStocks: (symbols: StockSymbol[]): Promise<StockItem[]> =>
      ipcRenderer.invoke(IPC.DATA_FETCH_STOCKS, symbols),
    fetchWeather: (options?: { city?: string; days?: number }): Promise<WeatherSnapshot> =>
      ipcRenderer.invoke(IPC.DATA_FETCH_WEATHER, options),
    getApiRegistry: (): Promise<ApiEndpointMeta[]> =>
      ipcRenderer.invoke(IPC.DATA_GET_API_REGISTRY),
  },
}

export type LingyueApi = typeof api

export function exposeMainUiApi(): void {
  if (process.contextIsolated) {
    try {
      contextBridge.exposeInMainWorld('lingyue', api)
    } catch (err) {
      console.error(err)
    }
  } else {
    ;(window as unknown as { lingyue: typeof api }).lingyue = api
  }
}
