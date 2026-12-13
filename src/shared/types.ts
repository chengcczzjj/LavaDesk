/** 壁纸资源描述（来自 assets/wallpaper/*）*/
export interface WallpaperItem {
  /** 文件夹名（唯一 id）*/
  id: string
  /** 显示名 */
  name: string
  /** 主资源（视频/图片/html）绝对路径或自定义协议 URL */
  source: string
  /** 类型：video / image / web */
  type: 'video' | 'image' | 'web'
  /** Runtime-only isolated URL for a web wallpaper package. */
  webUrl?: string
  /** 预览图（可选）*/
  preview?: string
  /** 原始 FlowWallDeskInfo.json 的额外字段 */
  meta?: Record<string, unknown>
  /** 壁纸独立设置 */
  settings?: WallpaperSettings
}

/** 每个壁纸独立的显示设置 */
export interface WallpaperSettings {
  volume?: number
  speed?: number
  scaling?: string
  flip?: string
}

/** 当前应用中的壁纸状态 */
export interface WallpaperState {
  current?: WallpaperItem
  volume: number
  muted: boolean
}

/** Wallpaper window layout across the Windows display topology. */
export type WallpaperDisplayMode = 'primary' | 'duplicate' | 'per-display' | 'span'

export interface DisplayBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface DisplayDescriptor {
  id: number
  /** Stable OS-backed key used for persisted wallpaper and widget assignment. */
  key: string
  label: string
  /** Windows/Electron reported monitor model name when available. */
  name?: string
  /** Win32 monitor device name, for example \\.\DISPLAY1. */
  deviceName?: string
  primary: boolean
  bounds: DisplayBounds
  /** Physical-pixel monitor rectangle used after attaching a WS_CHILD window. */
  nativeBounds?: DisplayBounds
  workArea: DisplayBounds
  scaleFactor: number
}

export interface WallpaperDisplaySegment {
  displayId: number
  displayKey: string
  bounds: DisplayBounds
  localBounds: DisplayBounds
  item: WallpaperItem
}

export interface WallpaperDisplayLayout {
  mode: WallpaperDisplayMode
  virtualBounds: DisplayBounds
  displays: WallpaperDisplaySegment[]
  playback?: { epochMs: number; audioEnabled: boolean }
}

/** One monitor-local wallpaper snapshot used by transparent glass widgets. */
export interface WallpaperFramePayload {
  displayKey: string
  bounds: DisplayBounds
  data: string
}

export interface WallpaperDisplaySettings {
  mode: WallpaperDisplayMode
  assignments: Record<string, string>
  displays: DisplayDescriptor[]
}

/** Wallpaper-library target. `all` means independently fill every monitor. */
export type WallpaperApplyTarget = 'current' | 'all' | number

/** 在线壁纸资源清单中的单项。资源包版本独立于应用版本。 */
export interface WallpaperResourceEntry {
  id: string
  title: string
  type: WallpaperItem['type']
  version: string
  size: number
  previewUrl?: string
  packageUrl: string
  sha256: string
  description?: string
  tags?: string[]
  author?: string
  license?: string
  updatedAt?: string
}

export type WallpaperResourceInstallState =
  | 'not-installed'
  | 'installed'
  | 'update-available'
  | 'downloading'
  | 'installing'
  | 'error'

export interface WallpaperResourceCatalogItem extends WallpaperResourceEntry {
  installState: WallpaperResourceInstallState
  installedVersion?: string
  localWallpaperId?: string
  cachedPreview?: string
  error?: string
}

export interface WallpaperResourceCatalog {
  source: 'network' | 'cache' | 'empty'
  updatedAt?: string
  fetchedAt: number
  items: WallpaperResourceCatalogItem[]
  warning?: string
}

export interface WallpaperResourceProgress {
  wallpaperId: string
  phase: 'downloading' | 'verifying' | 'installing' | 'complete' | 'error'
  percent: number
  transferredBytes?: number
  totalBytes?: number
  message: string
}

export interface WallpaperResourceActionResult {
  ok: boolean
  item?: WallpaperItem
  error?: string
}

/** 仅所有者模式可见；tokenHint 永远只返回掩码。 */
export interface WallpaperOwnerStatus {
  enabled: boolean
  configured: boolean
  repository: string
  branch: string
  manifestPath: string
  manifestUrl: string
  tokenHint?: string
  error?: string
}

export interface WallpaperOwnerConfigInput {
  token: string
  branch?: string
  manifestPath?: string
}

export interface WallpaperPublishInput {
  wallpaperId: string
  remoteId: string
  version: string
  releaseTag: string
  title: string
  description?: string
  author?: string
  license?: string
  tags?: string[]
}

export interface WallpaperPublishProgress {
  phase: 'packing' | 'uploading-package' | 'uploading-preview' | 'updating-manifest' | 'complete' | 'error'
  percent: number
  message: string
}

export interface WallpaperPublishResult {
  ok: boolean
  entry?: WallpaperResourceEntry
  releaseUrl?: string
  error?: string
}

/** 桌面组件元数据 */
export interface WidgetInstance {
  id: string
  type: string
  x: number
  y: number
  width: number
  height: number
  enabled: boolean
  config?: Record<string, unknown>
  /** Explicit sibling stacking order; larger values render above smaller ones. */
  stackOrder?: number
  /** Current Electron display id; refreshed from displayKey after topology changes. */
  displayId?: number
  /** Stable display binding. x/y are local to this display when present. */
  displayKey?: string
}

/** lavanotes:// commands LavaDesk may send to the separate LavaNotes app. */
export type LavaNotesCommand = 'new' | 'open' | 'manager'

export interface LavaNotesStatus {
  installed: boolean
  /** Name Windows reports for the registered app. */
  name?: string
  downloadUrl: string
}

export interface CanvasOcclusionState {
  occluded: boolean
  cursor: { x: number; y: number }
}

export interface NativeDockClickEvent {
  widgetId: string
  screenX: number
  screenY: number
  detectedAt: number
}

/** 桌面图标收纳条目 */
export interface DesktopIconItem {
  id: string
  name: string
  originalPath: string
  managedPath: string
  iconData?: string
  targetPath?: string
  targetArgs?: string
  workingDirectory?: string
  iconSourcePath?: string
  iconIndex?: number
  externalUrl?: string
  extension?: string
  isDirectory?: boolean
  removedFromDesktop: boolean
  x?: number
  y?: number
  order?: number
  addedAt: number
}

export interface DesktopIconImportResult {
  ok: boolean
  items: DesktopIconItem[]
  skipped?: string[]
  error?: string
}

export interface DesktopIconLaunchResult {
  ok: boolean
  error?: string
  requestId?: string
  method?: 'activate-existing' | 'external-url' | 'shortcut' | 'target-spawn' | 'target-shell' | 'fallback-shell'
  activatedExisting?: boolean
  readiness?: 'window-ready' | 'launch-accepted' | 'timed-out' | 'unavailable'
  readyElapsedMs?: number
}

export type DesktopIconContextMenuAction = 'open' | 'show-in-folder' | 'restore' | 'remove'

export interface DesktopIconContextMenuResult {
  ok: boolean
  action?: DesktopIconContextMenuAction
  error?: string
}

export interface DesktopIconRestoreResult {
  ok: boolean
  restored: string[]
  skipped: string[]
  restoredItemIds?: string[]
  error?: string
}

/* ===== 数据服务类型 ===== */

/** 新闻条目 */
export interface NewsItem {
  index: number
  title: string
  hot?: string
  url?: string
}

/** 股票行情 */
export interface StockItem {
  code: string
  name: string
  price: number | null
  change: number | null
  changePercent: number | null
}

/** 股票代码配置 */
export interface StockSymbol {
  code: string
  name: string
  market: string // '1' = 沪市, '0' = 深市
}

/** API 端点元数据（供 LLM 了解能力和限制） */
export interface ApiEndpointMeta {
  id: string
  name: string
  description: string
  provider: string
  baseUrl: string
  rateLimit: { maxRequests: number; periodMs: number; description: string }
  dataSchema: Record<string, string>
  configurable: { key: string; type: string; description: string; options?: string[] }[]
  currentUsage: { fetchCount: number; lastFetchTime: number | null; errorCount: number }
}

/** 桌面组件玻璃材质：经典毛玻璃（frosted）与动态折射液态玻璃（liquid） */
export type GlassMaterial = 'frosted' | 'liquid'

export type AppUpdatePhase =
  | 'unsupported'
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'installing'
  | 'not-available'
  | 'error'

export interface AppUpdateStatus {
  phase: AppUpdatePhase
  currentVersion: string
  availableVersion?: string
  progressPercent?: number
  transferredBytes?: number
  totalBytes?: number
  bytesPerSecond?: number
  lastCheckedAt?: number
  message?: string
  canCheck: boolean
  canInstall: boolean
}

export interface LaunchAtLoginStatus {
  enabled: boolean
  supported: boolean
  message?: string
}

export type WeatherConditionKind = 'sunny' | 'cloudy' | 'rainy' | 'snowy' | 'stormy' | 'foggy'

export interface WeatherSnapshot {
  ok: boolean
  location: string
  city?: string
  usedUserLocation: boolean
  current?: {
    temperature: number
    apparentTemperature: number
    humidity: number
    weatherCode: number
    weather: string
    condition: WeatherConditionKind
    windSpeed: number
    windDirection: number
  }
  forecast: Array<{
    date: string
    weatherCode: number
    weather: string
    condition: WeatherConditionKind
    tempMax: number
    tempMin: number
    precipitation: number
    windMax: number
  }>
  error?: string
}
