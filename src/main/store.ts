import Store from 'electron-store'
import type { WallpaperState, WidgetInstance, WallpaperDisplayMode, GlassMaterial } from '@shared/types'
import type { FlowWallDownload } from '@shared/flowwall'

interface AppSettings {
  launchAtLogin: boolean
}

export interface WallpaperDisplaySettingsStore {
  /** Determines whether wallpaper windows target one monitor, every monitor, or the virtual desktop. */
  mode: WallpaperDisplayMode
  /** Stable display key -> wallpaper id; absent entries fall back to wallpaper.current. */
  assignments: Record<string, string>
  /** Version of the persisted layout contract. Older releases used incompatible coordinates. */
  schemaVersion?: number
  /** Set after the user explicitly chooses a display layout. */
  userConfigured?: boolean
}

interface Schema {
  wallpaper: WallpaperState
  wallpaperDisplay: WallpaperDisplaySettingsStore
  widgets: WidgetInstance[]
  /** 跨壁纸保存的图标收纳与 Dock 组件 */
  globalIconWidgets?: WidgetInstance[]
  /** 全局桌面组件玻璃材质（经典毛玻璃 / 动态液态玻璃） */
  glassMaterial?: GlassMaterial
  /** 主界面窗口最后位置 */
  mainWindowBounds?: { x: number; y: number; width: number; height: number }
  /** Legacy Canvas origin retained only while old widget coordinates are migrated. */
  widgetCoordinateOrigin?: { x: number; y: number }
  /** 应用生命周期设置 */
  appSettings: AppSettings
  /** FlowWall 在线壁纸站的下载记录（去重与历史） */
  flowwallDownloads?: FlowWallDownload[]
}

const defaults: Schema = {
  wallpaper: { volume: 0.5, muted: true },
  // Start conservatively on the primary display. The user can opt into
  // duplicate, per-display, or span layouts after the first frame is stable.
  wallpaperDisplay: { mode: 'primary', assignments: {}, schemaVersion: 3, userConfigured: false },
  widgets: [],
  glassMaterial: 'frosted',
  appSettings: {
    launchAtLogin: true,
  },
}

export const store = new Store<Schema>({
  name: 'lavadesk-config',
  defaults,
})
