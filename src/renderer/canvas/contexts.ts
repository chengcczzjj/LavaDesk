import { createContext } from 'react'
import type { GlassMaterial } from '@shared/types'

/** 壁纸抽帧 URL（用于组件毛玻璃/液态玻璃背景） */
export const WallpaperFrameCtx = createContext<string | null>(null)

/** 当前组件在画布上的位置（用于壁纸采样偏移对齐） */
export const WidgetPosCtx = createContext<{ x: number; y: number }>({ x: 0, y: 0 })

/** 全局默认桌面组件玻璃材质（经典毛玻璃 frosted / 液态玻璃 liquid） */
export const GlassMaterialCtx = createContext<GlassMaterial>('frosted')

/** Increments whenever full-screen occlusion invalidates pointer/hover state. */
export const DesktopInteractionEpochCtx = createContext(0)
