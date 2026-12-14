import { memo } from 'react'

export const LIQUID_GLASS_FILTER_ID = 'lavadesk-liquid-glass'
export const LIQUID_GLASS_STRONG_FILTER_ID = 'lavadesk-liquid-glass-strong'

/**
 * Legacy compatibility mount point in Canvas.
 * Liquid Glass now renders directly through the singleton WebGL2 ray-traced
 * squircle refraction shader (`liquidGlassRenderer.ts`) with per-widget exact
 * pixel dimensions and zero SVG DOM filter allocation.
 */
export const LiquidGlassFilterDefs = memo(function LiquidGlassFilterDefs() {
  return null
})
