import { memo, useMemo } from 'react'

export const LIQUID_GLASS_FILTER_ID = 'lavadesk-liquid-glass'
export const LIQUID_GLASS_STRONG_FILTER_ID = 'lavadesk-liquid-glass-strong'

let cachedDisplacementMapUrl: string | null = null

/**
 * Generates a 256×256 R/G normal-displacement map modeling Snell's-law convex
 * meniscus refraction around a rounded rectangular glass slab.
 *
 * - Center plateau stays distortion-free (R=128, G=128) so text/icons remain legible.
 * - Outer curved bezel bends background wallpaper rays smoothly along the surface normal,
 *   producing the characteristic liquid-lens edge warp as dynamic wallpapers move behind it.
 */
export function getLiquidGlassDisplacementMapUrl(): string {
  if (cachedDisplacementMapUrl) return cachedDisplacementMapUrl
  if (typeof document === 'undefined') return ''

  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''

  const imageData = ctx.createImageData(size, size)
  const data = imageData.data

  // Account for the 12px bleed margin around the widget stage (~0.06 normalized inset)
  // so peak lens curvature aligns directly with the widget's visible rounded rim.
  const halfBox = 0.90
  const cornerRadius = 0.24
  const bezelWidth = 0.30

  for (let py = 0; py < size; py += 1) {
    const nyCoord = (py / (size - 1)) * 2 - 1 // [-1, 1]
    for (let px = 0; px < size; px += 1) {
      const nxCoord = (px / (size - 1)) * 2 - 1 // [-1, 1]

      // Signed distance to rounded box in [-1, 1]^2
      const qx = Math.abs(nxCoord) - (halfBox - cornerRadius)
      const qy = Math.abs(nyCoord) - (halfBox - cornerRadius)
      const outX = Math.max(qx, 0)
      const outY = Math.max(qy, 0)
      const outsideLen = Math.hypot(outX, outY)
      const insideDist = Math.min(Math.max(qx, qy), 0)
      const sdf = outsideLen + insideDist - cornerRadius

      // t in [0, 1]: 0 at inner flat plateau, 1 at outer rim
      const rawT = (sdf + bezelWidth) / bezelWidth
      let dispX = 0
      let dispY = 0

      if (rawT > 0) {
        // Smooth bell-shaped meniscus slope peaking right inside the glass rim
        // and tapering cleanly in the bleed zone to prevent sharp boundary seams.
        const t = Math.min(1.22, rawT)
        let gradX = 0
        let gradY = 0
        if (outsideLen > 1e-5) {
          gradX = (outX / outsideLen) * Math.sign(nxCoord)
          gradY = (outY / outsideLen) * Math.sign(nyCoord)
        } else if (qx > qy) {
          gradX = Math.sign(nxCoord)
        } else {
          gradY = Math.sign(nyCoord)
        }

        const rimCurve = t <= 1
          ? Math.pow(t, 1.85) * (1 - 0.18 * t)
          : Math.max(0, 0.82 * (1 - (t - 1) / 0.22))

        // Pull background rays inward along the convex surface normal
        dispX = -gradX * rimCurve
        dispY = -gradY * rimCurve
      }

      const idx = (py * size + px) * 4
      data[idx] = Math.max(0, Math.min(255, Math.round(128 + dispX * 127)))
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(128 + dispY * 127)))
      data[idx + 2] = 128
      data[idx + 3] = 255
    }
  }

  ctx.putImageData(imageData, 0, 0)
  cachedDisplacementMapUrl = canvas.toDataURL('image/png')
  return cachedDisplacementMapUrl
}

/**
 * Hidden singleton SVG filter bank mounted once inside the desktop Canvas.
 * Widgets using Liquid Glass reference `url(#lavadesk-liquid-glass)` with zero
 * per-widget SVG DOM duplication.
 */
export const LiquidGlassFilterDefs = memo(function LiquidGlassFilterDefs() {
  const mapUrl = useMemo(() => getLiquidGlassDisplacementMapUrl(), [])
  if (!mapUrl) return null

  return (
    <svg
      aria-hidden="true"
      width="0"
      height="0"
      style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden', pointerEvents: 'none' }}
    >
      <defs>
        <filter
          id={LIQUID_GLASS_FILTER_ID}
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={mapUrl}
            x="0%"
            y="0%"
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            result="bezelMap"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="bezelMap"
            scale="24"
            xChannelSelector="R"
            yChannelSelector="G"
            result="refracted"
          />
          <feColorMatrix
            in="refracted"
            type="saturate"
            values="1.18"
          />
        </filter>

        <filter
          id={LIQUID_GLASS_STRONG_FILTER_ID}
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={mapUrl}
            x="0%"
            y="0%"
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            result="bezelMapStrong"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="bezelMapStrong"
            scale="36"
            xChannelSelector="R"
            yChannelSelector="G"
            result="refractedStrong"
          />
          <feColorMatrix
            in="refractedStrong"
            type="saturate"
            values="1.24"
          />
        </filter>
      </defs>
    </svg>
  )
})
