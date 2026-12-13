import { useContext, useLayoutEffect, useRef } from 'react'
import type { CSSProperties } from 'react'
import type { GlassMaterial } from '@shared/types'
import { GlassMaterialCtx, WidgetPosCtx } from '../canvas/contexts'
import {
  BASE_WALLPAPER_FRAME_BLUR_PX,
  getWallpaperFrameAt,
  subscribeWallpaperFrame,
} from '../canvas/wallpaperFrameStore'
import { LIQUID_GLASS_FILTER_ID, LIQUID_GLASS_STRONG_FILTER_ID } from './LiquidGlassFilter'

const LIQUID_BLEED_PX = 12

/**
 * Lower the milky opacity of legacy frosted overlay colors when rendered in
 * Liquid Glass mode so live dynamic wallpaper refraction shines vividly through.
 */
function adaptOverlayForLiquidGlass(overlayColor: string): string {
  const rgbaMatch = /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([0-9.]+)\s*\)$/i.exec(overlayColor.trim())
  if (rgbaMatch) {
    const r = Number(rgbaMatch[1])
    const g = Number(rgbaMatch[2])
    const b = Number(rgbaMatch[3])
    const a = Number(rgbaMatch[4])
    // High-opacity white card overlays (0.6~0.85) become translucent crystal glass (~0.24~0.38)
    const liquidAlpha = a > 0.45 ? Math.min(0.42, Math.max(0.2, a * 0.42)) : Math.max(0.06, a * 0.78)
    return `linear-gradient(135deg, rgba(${r},${g},${b},${(liquidAlpha * 1.18).toFixed(3)}) 0%, rgba(${r},${g},${b},${(liquidAlpha * 0.56).toFixed(3)}) 48%, rgba(${r},${g},${b},${(liquidAlpha * 0.96).toFixed(3)}) 100%)`
  }
  return overlayColor
}

const liquidFresnelRimStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  borderRadius: 'inherit',
  padding: 1.25,
  background:
    'linear-gradient(135deg, rgba(255,255,255,0.92) 0%, rgba(255,255,255,0.22) 32%, rgba(186,230,253,0.16) 62%, rgba(255,255,255,0.72) 100%)',
  WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
  WebkitMaskComposite: 'xor',
  maskComposite: 'exclude',
  pointerEvents: 'none',
}

const liquidCausticsStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  borderRadius: 'inherit',
  background:
    'radial-gradient(120% 75% at 14% 8%, rgba(255,255,255,0.34) 0%, rgba(255,255,255,0.06) 38%, transparent 68%), radial-gradient(95% 60% at 88% 94%, rgba(224,242,254,0.22) 0%, transparent 62%)',
  boxShadow:
    'inset 0 1.5px 1px rgba(255,255,255,0.66), inset 1px 0 1px rgba(255,255,255,0.32), inset 0 -1.5px 2px rgba(255,255,255,0.26), inset 0 0 16px rgba(255,255,255,0.12)',
  pointerEvents: 'none',
}

/**
 * 光学玻璃背景层：支持「经典毛玻璃（frosted）」与「动态折射液态玻璃（liquid）」。
 *
 * - frosted：采样预模糊壁纸帧 + 二次高斯模糊与柔和着色。
 * - liquid：采样高清动态壁纸帧，经组件本地曲面透镜 SVG 位移滤镜折射边缘，并叠加 Fresnel 斜向镜面高光边与内焦散光晕。
 */
export function FrostedGlassBackground({
  overlayColor = 'rgba(255,255,255,0.85)',
  blurPx = 24,
  material,
  strongRefraction = false,
}: {
  overlayColor?: string
  blurPx?: number
  material?: GlassMaterial | 'auto'
  strongRefraction?: boolean
}) {
  const frameImageRef = useRef<HTMLImageElement>(null)
  const appliedFrameRef = useRef<string | null>(null)
  const pos = useContext(WidgetPosCtx)
  const globalMaterial = useContext(GlassMaterialCtx)
  const effectiveMaterial: GlassMaterial =
    material && material !== 'auto' ? material : globalMaterial
  const isLiquid = effectiveMaterial === 'liquid'

  const extraBlurPx = Math.sqrt(Math.max(0, blurPx ** 2 - BASE_WALLPAPER_FRAME_BLUR_PX ** 2))
  // Liquid glass keeps the interior optically crisp with slight dispersion softness
  const liquidBlurPx = Math.max(1.5, Math.min(8, (blurPx - 6) * 0.24 + 1.8))
  const bleedOffset = isLiquid ? LIQUID_BLEED_PX : 0

  const positionRef = useRef(pos)
  positionRef.current = pos
  const isLiquidRef = useRef(isLiquid)
  isLiquidRef.current = isLiquid

  const applyLatestFrameRef = useRef<() => void>(() => undefined)
  applyLatestFrameRef.current = () => {
    const image = frameImageRef.current
    if (!image) return
    const currentPos = positionRef.current
    const liquidMode = isLiquidRef.current
    const bleed = liquidMode ? LIQUID_BLEED_PX : 0
    const widgetX = window.screenX + currentPos.x
    const widgetY = window.screenY + currentPos.y
    const selected = getWallpaperFrameAt(widgetX, widgetY)
    const frame = liquidMode
      ? (selected?.sourceData ?? selected?.data ?? null)
      : (selected?.data ?? null)
    if (selected) {
      image.style.left = `${selected.bounds.x - widgetX + bleed}px`
      image.style.top = `${selected.bounds.y - widgetY + bleed}px`
      image.style.width = `${selected.bounds.width}px`
      image.style.height = `${selected.bounds.height}px`
    }
    if (frame === appliedFrameRef.current) return
    appliedFrameRef.current = frame
    if (frame) image.src = frame
    else image.removeAttribute('src')
  }

  useLayoutEffect(() => {
    const applyLatestFrame = () => applyLatestFrameRef.current()

    applyLatestFrame()
    return subscribeWallpaperFrame(applyLatestFrame)
  }, [])

  useLayoutEffect(() => {
    applyLatestFrameRef.current()
  }, [pos.x, pos.y, isLiquid])

  const filterUrl = strongRefraction
    ? `url(#${LIQUID_GLASS_STRONG_FILTER_ID})`
    : `url(#${LIQUID_GLASS_FILTER_ID})`

  return (
    <div
      data-glass-material={effectiveMaterial}
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 0,
        overflow: 'hidden',
        borderRadius: 'inherit',
        pointerEvents: 'none',
      }}
    >
      <div
        style={
          isLiquid
            ? {
                position: 'absolute',
                inset: -LIQUID_BLEED_PX,
                filter: filterUrl,
                willChange: 'filter',
                pointerEvents: 'none',
              }
            : {
                position: 'absolute',
                inset: 0,
                pointerEvents: 'none',
              }
        }
      >
        <img
          ref={frameImageRef}
          decoding="async"
          style={{
            position: 'absolute',
            left: -(window.screenX + pos.x) + bleedOffset,
            top: -(window.screenY + pos.y) + bleedOffset,
            width: window.innerWidth || window.screen.width,
            height: window.innerHeight || window.screen.height,
            maxWidth: 'none',
            maxHeight: 'none',
            filter: isLiquid
              ? `blur(${liquidBlurPx.toFixed(1)}px) saturate(1.16) brightness(1.03)`
              : `blur(${extraBlurPx}px) saturate(1.08)`,
            willChange: 'filter',
            pointerEvents: 'none',
            objectFit: 'fill',
          }}
          alt=""
          aria-hidden
        />
      </div>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: isLiquid ? adaptOverlayForLiquidGlass(overlayColor) : overlayColor,
          pointerEvents: 'none',
        }}
      />
      {isLiquid && <div style={liquidCausticsStyle} aria-hidden />}
      {isLiquid && <div style={liquidFresnelRimStyle} aria-hidden />}
    </div>
  )
}
