# LavaDesk 项目进展

> 源码与云端构建验证：2026-12-14（1.3.1）；最近本机安装验证：2026-09-05（1.1.12）。
> 2026-12-14 发布 1.3.1 热修复（GitHub Actions `windows-latest` 在 `main` 的 `aa14f42` 构建并发布至 `chengcczzjj/LavaDesk` GitHub Release，远端三项资产哈希与 `releases/latest` 更新源已独立复核）：彻底消除 `1.3.0` 中透明窗口毛玻璃 `<img>` `decoding="async"` 导致的 Dock 栏高清/模糊交替频闪（采用常驻 `opacity: 1` 双缓冲 `<img>` 后台 `decode()` 后原子切换 `zIndex`）；同日 1.3.0 完成去 AI/桌宠及 20 项重型依赖精简（安装包缩减约 43.7 MiB 至 308.68 MiB）、主进程与 Dock 性能优化。
> 1.2.0 起应用改名 LavaDesk（原灵月桌面 / LingyueDesk）：新安装标识、可执行文件与数据目录，首次启动自动迁移旧数据；便签拆分为独立软件 [LavaNotes](https://github.com/chengcczzjj/LavaNotes)。
> 状态依据现有源码与开发记录，不使用无验收口径的完成百分比；“已实现”不等于所有设备场景均已实测。

## 当前方向与阅读入口

高性能动态壁纸与玻璃质感桌面组件优先：聚焦动态/网页/静态壁纸、多显示器独立构图、经典毛玻璃与液态玻璃桌面组件、图标收纳袋与桌面 Dock 的极致流畅度与低内存占用。

- 架构与运行时数据边界：[项目开发指南](other/灵月项目开发指南%20.md)。
- 修复经验与测试入口：[开发经验](dev-lessons.md)；事件证据：[近期日志及归档](dev-log.md)。
- 设计草案、有效性和旧路径：[知识索引](knowledge-index.md)；工程协作规则：[AGENTS.md](../../AGENTS.md)。

## 技术与架构快照

依赖版本以 [package.json](../../package.json) / `package-lock.json` 为准。当前主线为 Electron 39、electron-vite 5、React 19、TypeScript 5.9、Tailwind CSS v4、Framer Motion；配置存储仅使用轻量 `electron-store` 与 userData JSON 覆盖层（已移除 `better-sqlite3`、`drizzle-orm`、AI SDK、OCR 与 Office 文档解析依赖）。

- 三类渲染入口：`main-ui` 壁纸与组件管理（二级页面 `React.lazy` 按需分包）、逐显示器 `wallpaper`、单一透明 `canvas`；托盘不是窗口类型。
- 壁纸四模式均以显示器本地窗口渲染，延展为同一虚拟构图逐屏裁切；组件保存稳定显示器键与屏幕本地坐标。
- 主进程通过角色化、单入口 sandbox preload 连接三个渲染入口。
- 安装包内资源提供只读默认值；用户导入、在线下载、壁纸设置与组件覆盖写 userData。

## 核心系统

| 模块 | 当前能力 | 未完成/验证边界 |
| --- | --- | --- |
| 壁纸管理 | 三源导入/下载/校验/更新/应用/删除；当前、次屏、断开屏幕的分配及进行中的应用均阻止资源删除/替换 | 远端服务可用性需运行时核验；清除分配后才可删除资源 |
| 网页壁纸 | HTML 仅导入选中文件；依赖资源用 ZIP；按包独立来源、realpath 边界与 CSP/iframe 沙箱 | 隔离 Electron 已验证资源加载与越界拒绝；不保证任意第三方网页兼容 |
| 原生壁纸贴合 | Win32 父级本地坐标、物理矩形校验、失败重试 | 多设备/DPI 组合仍需实机验收 |
| 多显示器 | 四模式/逐屏窗口/稳定归属；[displayLayout.ts](../../src/main/windows/displayLayout.ts) 缓存显示器枚举与显示模式，避免高频命中循环重复读盘与 Win32 枚举；视频共同时钟、复制/延展仅主屏出声 | 混合 DPI 双屏未验收；独立视频纠偏不是帧精确同步，通用网页动画未同步 |
| 壁纸设置 | 按壁纸 ID 串行合并和原子保存，合并排队中的滑条写入；范围校验，当前快照与逐屏渲染同源，零音量可持久化 | 实际多设备仍需验收 |
| 毛玻璃与液态玻璃 | 逐屏抽帧与边界；经典毛玻璃采用常驻 `opacity: 1` 双缓冲 `<img>` 后台 `decode()` 后原子换层（保持 768p/4fps 且彻底消除透明窗口换帧频闪）；**液态玻璃**对齐 GitHub 开源方案（`iyinchao/liquid-glass-studio` + `0kzh/glisse`）重构为多通道 WebGL2 光学管线（每帧预计算 `.clear` / `.regular` 两级两遍分离式高斯 FBO + `turn = max(r, refThickness)` 无折痕圆角法线 + 斯涅尔向内凸透镜液滴弯折 + 7 波长连续光谱色散 + CIE LCH 感知空间高光 + `1.28px` iOS 26.1 对角各向异性镜面边 + `copy` 原子上屏），激活时按需切换 1280p/15fps 高清抽帧；静态图片壁纸交付首帧后 `capturePage` 自动停表 | 新版液态玻璃待用户确认预览后升版发布（已上线 `1.3.1` 含频闪修复）；多屏混合 DPI 与 Windows 实机验收待复核 |
| 主界面与托盘 | 默认直达「我的壁纸」，页面按需懒加载、单实例、主窗口显隐、托盘快速切页与退出；启动后延迟初始化自动更新与壁纸资源检查，优先恢复桌面 | 无完整 UI E2E |
| IPC/preload | 共享通道、角色化 bridge、sandbox 窗口（3 类角色） | 新增能力仍须同步校验与契约测试 |
| 自动更新 | 启动后延迟检查、每 6 小时及唤醒后检查，失败按 2–60 分钟退避重试；发现新版本后台自动下载，完成后系统通知与托盘/侧栏“重启并更新”，安装由用户确认 | 配置/安全/重试契约已测试；真实网络中断与睡眠唤醒需实机观察 |
| 开机启动 | 安装版注册启动项，设置可关闭 | 锁屏/开机恢复依赖 Windows 实机验证 |
| 发行 | 已发布 [1.3.1](../../doc/发布说明/1.3.1.md)（Run `49243855567`，tag `v1.3.1` 指向 `aa14f42`），由 [Windows 发布流程](../../.github/workflows/release-windows.yml) 在 CI 构建并经 [verify-windows-release.mjs](../../scripts/verify-windows-release.mjs) 与会话内独立下载核验清单/哈希/asar 及 `releases/latest` 更新源后上线 | 未在 Windows 实机覆盖安装验收；未配置 Windows 代码签名证书 |

## 桌面组件与管理界面

| 模块 | 当前能力 | 未完成/验证边界 |
| --- | --- | --- |
| 通用组件系统 | 增删改、编辑拖拽/安全长按、网格、边界、避让、显式 stackOrder；画布回退命中区域缓存，无交互组件或遮挡时跳过原生指针轮询 | 已退役类型（`todo-board`、`pet`、`generated-widget`）仍能安全解析并在加载时过滤，见 [widget-data.ts](../../src/shared/widget-data.ts) |
| 配置持久化 | 实际主屏壁纸/无壁纸独立命名空间；只读不回写、旧数据读取与新增限额分离、原子保存，切换/退出前排空待写快照；损坏/写失败保留现场并阻止替换 | 跨屏拖动与异常断电仍需实机复核 |
| 组件可见性 | 工作区缩小时临时钳制显示位置，保存坐标不变；断开显示器的绑定仍保留 | 极小屏幕上大尺寸组件不自动缩放 |
| 组件管理 | 悬浮/卡片/图标管理/便签四分类、顶部全局玻璃质感切换栏、右键浮动工具栏（含收纳袋/Dock 独立材质覆盖）、按需加载新闻/股票预览 | 无 |
| 时钟 | clock/elegantclock/pixelclock/graphicdatetime 四种形态 | 按一个时钟能力模块维护 |
| Text / WhiteNoise / Calendar | 自定义桌面文字；11 种白噪音（中文名）、音量档位、定时关闭（到点渐弱）与播放波纹；日历多视图 | 功能记录保留 |
| News / Stocks | 新闻热搜（头条/微博/百度/知乎/B站）和东方财富行情 API 已对接 | 公网接口时效/异常值需运行时兜底 |
| Weather / GraphicDateTime 天气 | 共用主进程天气服务 [weather-service.ts](../../src/main/services/weather-service.ts) 与轻量城市定位 [location-service.ts](../../src/main/services/location-service.ts)（6h 缓存）；10 分钟刷新、失败 1 分钟重试 | 未实时调用公网接口验收 |
| Audio | 可视化展示和频率映射已实现 | 缺少实时音频输入 |
| QuickTools / SysMonitor | 快捷工具六项动作（回收站、截图、便签、显示桌面、资源管理器、Windows 设置）并有执行反馈；系统监控每 2 秒读取真实 CPU/内存、CPU 折线与负载配色 | 截图依赖 Windows `ms-screenclip:`；实机点击需在 Windows 验收 |
| 图标收纳 / Dock | 纵向/横向/自适应收纳与桌面 Dock 四种形态及跨壁纸全局保存；Dock 槽位中心坐标在 `useLayoutEffect` 与 `onMouseEnter` 批量缓存，`mousemove` 放大动画零 DOM 同步回流；收纳袋默认显示标签时跳过悬停父状态重渲染，子项 `React.memo` 隔离 + 异步解码图标，支持独立切换液态玻璃强折射镜片 | 单项移回桌面/拖出恢复体验与真实 Shell 场景仍待细化 |
| 便签（LavaNotes） | 内置便利贴已移除；“小组件 > 便签”页检测 `lavanotes://` 协议，已安装则新建/显示/打开管理，未安装则提示下载；旧便利贴按命名空间备份到 userData 的 `legacy-sticky-notes/` | 协议检测需 Windows 实机确认 |
| 壁纸库/在线库 UI | 本地库、在线下载/更新/删除，所有者发布管理入口 | 所有者 UI 不等同授权，后端身份与仓库权限独立检查 |
| FlowWall 在线壁纸库 | 壁纸资源下的“FlowWall 发现”内嵌站点（独立分区、无 Node/preload、导航分类）；接管站点下载，按文件头校验、改名、判重后导入「我的壁纸」并标注来源，面板内一键设为壁纸；`lingyue://` 打开/导入协议（导入需确认）；设计见 [FlowWall 在线壁纸库接入设计](../../doc/FlowWall在线壁纸库接入设计.md) | 真实站点下载按钮与 Windows DPI 下视图贴合待实机验收 |

## 验证与待办

已有 Node 单元/契约测试，`npm.cmd test` 包含类型、只读 lint 和测试；部分测试核对源码结构，不等于端到端。命令与分层验证规则见根规则，测试数量只写实际执行当次日志，不在此维护常驻计数。

`npm.cmd run test:electron:smoke` 使用隐藏 Electron 窗口、独立临时 userData 与合成资源验证协议沙箱、生产壁纸渲染器、显示工具栏与 FlowWall 下载接管（需本地具备已下载的 Electron 二进制）。

- [x] 优化 Canvas 高频同步存储/原生拓扑查询，以及静态壁纸 watchdog 的重复 `capturePage`；保持输入/毛玻璃效果等价并扩展液态玻璃材质。
- [ ] 混合 DPI 双屏：左右/负坐标、主屏切换、四种壁纸模式、热插拔、组件跨屏持久化与逐屏毛玻璃/液态玻璃折射对齐。
- [ ] 补齐 Windows 全屏/长锁屏/远控场景验证与可重复的集成/E2E 覆盖。
- [ ] 完成 Audio 实时输入；天气公网异常与长期运行实测；图标单项移回/拖出恢复体验。
- [ ] Windows 实机安装与性能验收：冷启动耗时、动态/静态壁纸常驻内存与 GPU 占用、Dock 悬停放大帧率、液态玻璃在动态视频壁纸上的视觉表现；配置 Windows 代码签名。
- [ ] 桌面图标导入测试依赖 Windows 路径分隔符，在 Linux 上失败；如需跨平台 CI 应改为平台无关断言。

## 常用源码入口

| 需求 | 入口 |
| --- | --- |
| 共享通道/类型/组件校验 | [ipc-channels.ts](../../src/shared/ipc-channels.ts)、[types.ts](../../src/shared/types.ts)、[widget-data.ts](../../src/shared/widget-data.ts) |
| 组件尺寸/保存/玻璃材质 IPC | [widgetIpc.ts](../../src/main/ipc/widgetIpc.ts) |
| 毛玻璃与液态玻璃渲染 | [FrostedGlassBackground.tsx](../../src/renderer/widgets/FrostedGlassBackground.tsx)、[liquidGlassRenderer.ts](../../src/renderer/widgets/liquidGlassRenderer.ts)、[wallpaperFrameStore.ts](../../src/renderer/canvas/wallpaperFrameStore.ts) |
| 组件渲染/主题/浮动工具栏 | [widgets/index.tsx](../../src/renderer/widgets/index.tsx)、[FloatingToolbar.tsx](../../src/renderer/widgets/FloatingToolbar.tsx)、[shared/constants.tsx](../../src/renderer/widgets/shared/constants.tsx) |
| 显示器布局缓存与画布命中 | [displayLayout.ts](../../src/main/windows/displayLayout.ts)、[canvasWindow.ts](../../src/main/windows/canvasWindow.ts) |
| 运行时可变路径与按需诊断 | [userDataPaths.ts](../../src/main/runtime/userDataPaths.ts)、[diagnosticLog.ts](../../src/main/runtime/diagnosticLog.ts) |
| 图标收纳 / Dock / 便签入口 | [DesktopIcons.tsx](../../src/renderer/widgets/DesktopIcons/DesktopIcons.tsx)、[LavaNotesPanel.tsx](../../src/renderer/main-ui/pages/widgets/LavaNotesPanel.tsx)、[lavanotes-service.ts](../../src/main/services/lavanotes-service.ts) |
| 旧版数据迁移 | [legacyUserDataCore.ts](../../src/main/runtime/legacyUserDataCore.ts)、[legacyDataMigration.ts](../../src/main/runtime/legacyDataMigration.ts) |

更多代码与测试入口按知识索引/经验检索，不在状态页重复维护全量文件清单。
