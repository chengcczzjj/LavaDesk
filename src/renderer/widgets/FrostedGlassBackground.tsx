import { useContext, useEffect, useLayoutEffect, useRef } from 'react'
import type { CSSProperties } from 'react'
import type { GlassMaterial } from '@shared/types'
import { GlassMaterialCtx, WidgetPosCtx } from '../canvas/contexts'
import {
  BASE_WALLPAPER_FRAME_BLUR_PX,
  getWallpaperFrameAt,
  subscribeWallpaperFrame,
} from '../canvas/wallpaperFrameStore'
import {
  renderLiquidGlassToCanvas,
  subscribeLiquidFallbackReady,
} from './liquidGlassRenderer'

export function useEffectiveGlassMaterial(material?: GlassMaterial | 'auto'): GlassMaterial {
  const globalMaterial = useContext(GlassMaterialCtx)
  return material && material !== 'auto' ? material : globalMaterial
}

/**
 * 光学玻璃背景层：支持「经典毛玻璃（frosted）」与「苹果光学折射液态玻璃（liquid）」。
 *
 * - frosted：双缓冲 ping-pong <img> 采样预模糊壁纸帧，后台解码完成后原子切换层级，
 *   彻底杜绝透明窗口换帧时漏出底层高清壁纸造成的闪烁。
 * - liquid：由多通道 WebGL2 物理光学着色器按组件真实像素尺寸、屏幕精确偏移与圆角半径
 *   实时追踪斯涅尔向内折射、7 波长光谱色散与 CIE LCH 对角镜面高光，同步 copy 到 <canvas> 零闪烁呈现。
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
  const rootRef = useRef<HTMLDivElement>(null)
  const imgARef = useRef<HTMLImageElement>(null)
  const imgBRef = useRef<HTMLImageElement>(null)
  const liquidCanvasRef = useRef<HTMLCanvasElement>(null)
  const frontSlotRef = useRef<0 | 1>(0)
  const hasPaintedFrostedRef = useRef(false)
  const wasLiquidRef = useRef(false)
  const swapTokenRef = useRef(0)
  const appliedFrameRef = useRef<string | null>(null)
  const metricsRef = useRef({
    left: 0,
    top: 0,
    width: 0,
    height: 0,
    cornerRadius: 18,
    hasBox: false,
  })

  const pos = useContext(WidgetPosCtx)
  const effectiveMaterial = useEffectiveGlassMaterial(material)
  const isLiquid = effectiveMaterial === 'liquid'

  const extraBlurPx = Math.sqrt(Math.max(0, blurPx ** 2 - BASE_WALLPAPER_FRAME_BLUR_PX ** 2))

  const positionRef = useRef(pos)
  positionRef.current = pos
  const propsRef = useRef({ isLiquid, blurPx, overlayColor, strongRefraction })
  propsRef.current = { isLiquid, blurPx, overlayColor, strongRefraction }

  const measureRootMetrics = () => {
    const root = rootRef.current
    if (!root) return
    const rect = root.getBoundingClientRect()
    const computedRadius = Number.parseFloat(window.getComputedStyle(root).borderTopLeftRadius)
    const width = rect.width || root.offsetWidth || 0
    const height = rect.height || root.offsetHeight || 0
    metricsRef.current = {
      left: rect.width > 0 ? rect.left : positionRef.current.x,
      top: rect.height > 0 ? rect.top : positionRef.current.y,
      width,
      height,
      cornerRadius: Number.isFinite(computedRadius) && computedRadius > 0 ? computedRadius : 18,
      hasBox: width > 1 && height > 1,
    }
  }

  const applyLatestFrameRef = useRef<() => void>(() => undefined)
  applyLatestFrameRef.current = () => {
    const currentPos = positionRef.current
    const {
      isLiquid: liquidMode,
      blurPx: currentBlur,
      overlayColor: currentOverlay,
      strongRefraction: currentStrong,
    } = propsRef.current
    if (!metricsRef.current.hasBox) {
      measureRootMetrics()
    }
    const localLeft = metricsRef.current.hasBox ? metricsRef.current.left : currentPos.x
    const localTop = metricsRef.current.hasBox ? metricsRef.current.top : currentPos.y
    const widgetX = window.screenX + localLeft
    const widgetY = window.screenY + localTop
    const selected = getWallpaperFrameAt(widgetX, widgetY)

    if (liquidMode) {
      const targetCanvas = liquidCanvasRef.current
      if (!targetCanvas || !selected) return
      const { width, height, cornerRadius } = metricsRef.current
      renderLiquidGlassToCanvas({
        targetCanvas,
        frame: selected,
        widgetScreenX: widgetX,
        widgetScreenY: widgetY,
        width,
        height,
        cornerRadius,
        blurPx: currentBlur,
        overlayColor: currentOverlay,
        strongRefraction: currentStrong,
      })
      return
    }

    const imgA = imgARef.current
    const imgB = imgBRef.current
    if (!imgA || !imgB) return

    if (selected) {
      const leftPx = `${selected.bounds.x - widgetX}px`
      const topPx = `${selected.bounds.y - widgetY}px`
      const widthPx = `${selected.bounds.width}px`
      const heightPx = `${selected.bounds.height}px`
      for (const el of [imgA, imgB]) {
        el.style.left = leftPx
        el.style.top = topPx
        el.style.width = widthPx
        el.style.height = heightPx
      }
    }

    const frame = selected?.data ?? null
    if (frame === appliedFrameRef.current) return
    appliedFrameRef.current = frame

    if (!frame) {
      swapTokenRef.current += 1
      hasPaintedFrostedRef.current = false
      imgA.removeAttribute('src')
      imgB.removeAttribute('src')
      return
    }

    // First frame on mount: seed BOTH layers at opacity:1 so neither layer can ever
    // expose the transparent window underneath during future z-index swaps.
    if (!hasPaintedFrostedRef.current) {
      const image = frontSlotRef.current === 0 ? imgA : imgB
      const back = frontSlotRef.current === 0 ? imgB : imgA
      image.style.zIndex = '2'
      image.style.opacity = '1'
      back.style.zIndex = '1'
      back.style.opacity = '1'
      image.src = frame
      back.src = frame
      hasPaintedFrostedRef.current = true
      return
    }

    // Subsequent frames: keep BOTH layers at opacity:1 permanently!
    // Decode the incoming frame in the underneath layer (zIndex:1) while the front
    // layer (zIndex:2) covers 100% of the widget, then swap zIndex after rasterization.
    const frontImage = frontSlotRef.current === 0 ? imgA : imgB
    const image = frontSlotRef.current === 0 ? imgB : imgA
    const token = ++swapTokenRef.current
    image.style.zIndex = '1'
    image.style.opacity = '1'
    image.src = frame

    const commitSwap = () => {
      if (token !== swapTokenRef.current) return
      window.requestAnimationFrame(() => {
        if (token !== swapTokenRef.current) return
        image.style.zIndex = '2'
        frontImage.style.zIndex = '1'
        frontSlotRef.current = frontSlotRef.current === 0 ? 1 : 0
      })
    }

    if (typeof image.decode === 'function') {
      image.decode().then(commitSwap, commitSwap)
    } else {
      commitSwap()
    }
  }

  useLayoutEffect(() => {
    measureRootMetrics()
    const applyLatestFrame = () => applyLatestFrameRef.current()
    applyLatestFrame()
    const offFrame = subscribeWallpaperFrame(applyLatestFrame)
    const offFallback = subscribeLiquidFallbackReady(applyLatestFrame)
    return () => {
      offFrame()
      offFallback()
    }
  }, [])

  useEffect(() => {
    const root = rootRef.current
    if (!root || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(() => {
      measureRootMetrics()
      applyLatestFrameRef.current()
    })
    observer.observe(root)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    if (wasLiquidRef.current && !isLiquid) {
      // Force fresh frosted sync only when actually switching back from liquid to frosted
      appliedFrameRef.current = null
      hasPaintedFrostedRef.current = false
    }
    measureRootMetrics()
    wasLiquidRef.current = isLiquid
    applyLatestFrameRef.current()
  }, [pos.x, pos.y, isLiquid, blurPx, overlayColor, strongRefraction])

  const baseImgStyle: CSSProperties = {
    position: 'absolute',
    left: -(window.screenX + pos.x),
    top: -(window.screenY + pos.y),
    width: window.innerWidth || window.screen.width,
    height: window.innerHeight || window.screen.height,
    maxWidth: 'none',
    maxHeight: 'none',
    filter: `blur(${extraBlurPx}px) saturate(1.08)`,
    willChange: 'filter',
    pointerEvents: 'none',
    objectFit: 'fill',
  }

  return (
    <div
      ref={rootRef}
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
      {isLiquid ? (
        <canvas
          ref={liquidCanvasRef}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            display: 'block',
            pointerEvents: 'none',
          }}
          aria-hidden
        />
      ) : (
        <>
          <img
            ref={imgARef}
            style={{ ...baseImgStyle, zIndex: 2, opacity: 1 }}
            alt=""
            aria-hidden
          />
          <img
            ref={imgBRef}
            style={{ ...baseImgStyle, zIndex: 1, opacity: 1 }}
            alt=""
            aria-hidden
          />
          <div
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 3,
              background: overlayColor,
              pointerEvents: 'none',
            }}
          />
        </>
      )}
    </div>
  )
}
