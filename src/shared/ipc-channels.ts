/**
 * IPC 通道常量集中定义。
 * 渲染进程与主进程必须使用同一组常量，避免散落硬编码字符串。
 */
export const IPC = {
  // 应用 / 窗口
  APP_QUIT: 'app:quit',
  APP_SHOW_MAIN: 'app:show-main',
  APP_NAVIGATE: 'app:navigate',
  APP_SCREEN_SNIP: 'app:screen-snip',
  SYSTEM_STATS: 'system:stats',
  APP_OPEN_SETTINGS: 'app:open-settings',
  APP_OPEN_EXPLORER: 'app:open-explorer',
  APP_OPEN_RECYCLE_BIN: 'app:open-recycle-bin',
  APP_SHOW_DESKTOP: 'app:show-desktop',
  APP_GET_VERSION: 'app:get-version',
  APP_GET_LAUNCH_AT_LOGIN: 'app:get-launch-at-login',
  APP_SET_LAUNCH_AT_LOGIN: 'app:set-launch-at-login',
  APP_UPDATE_GET_STATUS: 'app:update-get-status',
  APP_UPDATE_CHECK: 'app:update-check',
  APP_UPDATE_DOWNLOAD: 'app:update-download',
  APP_UPDATE_INSTALL: 'app:update-install',
  APP_UPDATE_STATE_CHANGED: 'app:update-state-changed',
  // 主界面 → 主进程：独立便签软件 LavaNotes 的检测、唤起与下载
  LAVANOTES_STATUS: 'lavanotes:status',
  LAVANOTES_OPEN: 'lavanotes:open',
  LAVANOTES_DOWNLOAD: 'lavanotes:download',
  WIN_MINIMIZE: 'win:minimize',
  WIN_MAXIMIZE_TOGGLE: 'win:maximize-toggle',
  WIN_CLOSE: 'win:close',

  // 壁纸
  WALLPAPER_LIST: 'wallpaper:list',
  WALLPAPER_APPLY: 'wallpaper:apply',
  WALLPAPER_GET_CURRENT: 'wallpaper:get-current',
  WALLPAPER_PICK_FILE: 'wallpaper:pick-file',
  WALLPAPER_GRANT_PREVIEW: 'wallpaper:grant-preview',
  WALLPAPER_IMPORT: 'wallpaper:import',
  WALLPAPER_REMOVE: 'wallpaper:remove',
  WALLPAPER_ATTACH_STATUS: 'wallpaper:attach-status',
  WALLPAPER_SAVE_SETTINGS: 'wallpaper:save-settings',
  WALLPAPER_UPDATE_SETTING: 'wallpaper:update-setting',
  WALLPAPER_DISPLAY_GET_SETTINGS: 'wallpaper-display:get-settings',
  WALLPAPER_DISPLAY_SET_MODE: 'wallpaper-display:set-mode',
  WALLPAPER_DISPLAY_SET_ASSIGNMENT: 'wallpaper-display:set-assignment',
  WALLPAPER_DISPLAY_LAYOUT: 'wallpaper-display:layout',
  WALLPAPER_DISPLAY_LAYOUT_CHANGED: 'wallpaper-display:layout-changed',
  WALLPAPER_DISPLAY_GET_LAYOUT: 'wallpaper-display:get-layout',
  WALLPAPER_RESOURCE_CATALOG: 'wallpaper-resource:catalog',
  WALLPAPER_RESOURCE_REFRESH: 'wallpaper-resource:refresh',
  WALLPAPER_RESOURCE_INSTALL: 'wallpaper-resource:install',
  WALLPAPER_RESOURCE_REMOVE: 'wallpaper-resource:remove',
  WALLPAPER_RESOURCE_PROGRESS: 'wallpaper-resource:progress',
  WALLPAPER_RESOURCE_CATALOG_CHANGED: 'wallpaper-resource:catalog-changed',
  // FlowWall 在线壁纸站（嵌入视图 + 下载导入）
  FLOWWALL_ATTACH: 'flowwall:attach',
  FLOWWALL_DETACH: 'flowwall:detach',
  FLOWWALL_NAVIGATE: 'flowwall:navigate',
  FLOWWALL_OPEN_EXTERNAL: 'flowwall:open-external',
  FLOWWALL_GET_STATE: 'flowwall:get-state',
  FLOWWALL_CANCEL_DOWNLOAD: 'flowwall:cancel-download',
  FLOWWALL_CLEAR_DOWNLOADS: 'flowwall:clear-downloads',
  // 主进程 → 主界面
  FLOWWALL_VIEW_STATE: 'flowwall:view-state',
  FLOWWALL_DOWNLOAD_CHANGED: 'flowwall:download-changed',
  WALLPAPER_OWNER_STATUS: 'wallpaper-owner:status',
  WALLPAPER_OWNER_CONFIGURE: 'wallpaper-owner:configure',
  WALLPAPER_OWNER_CLEAR_CREDENTIALS: 'wallpaper-owner:clear-credentials',
  WALLPAPER_OWNER_PUBLISH: 'wallpaper-owner:publish',
  WALLPAPER_OWNER_PUBLISH_PROGRESS: 'wallpaper-owner:publish-progress',
  // 主进程 → 壁纸窗口
  WALLPAPER_LOAD: 'wallpaper:load',
  // 壁纸窗口 → 主进程：媒体首帧/页面已可显示
  WALLPAPER_READY: 'wallpaper:ready',
  // 壁纸抽帧（壁纸窗口 → 主进程 → 画布窗口）
  WALLPAPER_FRAME: 'wallpaper:frame',
  // 画布根据当前组件声明是否需要实时壁纸帧
  WALLPAPER_CAPTURE_DEMAND: 'wallpaper:capture-demand',

  // 桌面组件
  WIDGET_LIST: 'widget:list',
  WIDGET_ADD: 'widget:add',
  WIDGET_REMOVE: 'widget:remove',
  WIDGET_UPDATE: 'widget:update',
  WIDGET_UPDATE_CONFIG: 'widget:update-config',
  WIDGET_CONFIG_SAVE: 'widget:config-save',
  WIDGET_CONFIG_LOAD: 'widget:config-load',
  WIDGET_GET_GLASS_MATERIAL: 'widget:get-glass-material',
  WIDGET_SET_GLASS_MATERIAL: 'widget:set-glass-material',
  WIDGET_GLASS_MATERIAL_CHANGED: 'widget:glass-material-changed',
  DESKTOP_ICON_IMPORT: 'desktop-icon:import',
  DESKTOP_ICON_LAUNCH: 'desktop-icon:launch',
  DESKTOP_ICON_REFRESH: 'desktop-icon:refresh',
  DESKTOP_ICON_CONTEXT_MENU: 'desktop-icon:context-menu',
  // 主进程 → 画布
  WIDGET_SYNC: 'widget:sync',
  // 画布 → 主进程：鼠标穿透切换
  CANVAS_SET_IGNORE_MOUSE: 'canvas:set-ignore-mouse',
  // 画布 → 主进程：指针手势生命周期，防止拖拽中途穿透
  CANVAS_SET_POINTER_ACTIVE: 'canvas:set-pointer-active',
  // 画布 → 主进程：Dock 交互链路持久化诊断事件
  CANVAS_DIAGNOSTIC: 'canvas:diagnostic',
  // 主进程 -> 画布：Windows 透明窗口丢失 pointerdown 时的 Dock 单击兜底
  CANVAS_NATIVE_DOCK_CLICK: 'canvas:native-dock-click',
  // 画布 → 主进程：原生右键菜单
  CANVAS_CONTEXT_MENU: 'canvas:context-menu',
  // 画布 → 主进程：编辑模式（z-order + 穿透 + 焦点）
  CANVAS_SET_EDIT_MODE: 'canvas:set-edit-mode',
  // 主进程 → 画布：桌面被全屏窗口遮挡/重新可见
  CANVAS_OCCLUSION_CHANGED: 'canvas:occlusion-changed',
  // 主进程 → 画布：原生鼠标抬起但 renderer 丢失 pointerup 时强制清理手势
  CANVAS_POINTER_RESET: 'canvas:pointer-reset',
  // 画布 → 主进程：按实际 DOM 渲染结果上报可交互组件的命中区域
  CANVAS_SET_HIT_REGIONS: 'canvas:set-hit-regions',
  // 主进程 → 画布：光标处组件被其他窗口遮住，暂停悬停反馈
  CANVAS_POINTER_OCCLUDED: 'canvas:pointer-occluded',
  // 主进程 → 壁纸窗口：暂停/恢复帧捕获（全屏遮挡优化）
  WALLPAPER_PAUSE_CAPTURE: 'wallpaper:pause-capture',

  // 数据服务
  DATA_FETCH_NEWS: 'data:fetch-news',
  DATA_FETCH_STOCKS: 'data:fetch-stocks',
  DATA_FETCH_WEATHER: 'data:fetch-weather',
  DATA_GET_API_REGISTRY: 'data:get-api-registry',
} as const

export type IpcChannel = (typeof IPC)[keyof typeof IPC]
