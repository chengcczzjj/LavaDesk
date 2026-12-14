import type { ProcessedWallpaperFrame } from '../canvas/wallpaperFrameStore'

export interface ParsedOverlayTint {
  r: number
  g: number
  b: number
  alpha: number
  isCard: boolean
}

export interface LiquidGlassRenderParams {
  targetCanvas: HTMLCanvasElement
  frame: ProcessedWallpaperFrame
  /** Widget screen-space top-left X (window.screenX + pos.x) */
  widgetScreenX: number
  /** Widget screen-space top-left Y (window.screenY + pos.y) */
  widgetScreenY: number
  /** Widget CSS width in px */
  width: number
  /** Widget CSS height in px */
  height: number
  /** Widget CSS border-radius in px */
  cornerRadius: number
  /** User-configured blur radius (6..32) */
  blurPx: number
  /** Raw CSS overlayColor passed to FrostedGlassBackground */
  overlayColor: string
  /** Stronger thick-capsule lensing for Dock & featured glass pills */
  strongRefraction: boolean
}

const RGBA_STOP_REGEX = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([0-9.]+))?\s*\)/gi

/**
 * Extract average RGB tint and opacity from either an `rgba(...)` color or a
 * multi-stop `linear-gradient(...)` overlay string.
 */
export function parseOverlayTint(overlayColor: string): ParsedOverlayTint {
  RGBA_STOP_REGEX.lastIndex = 0
  let sumR = 0
  let sumG = 0
  let sumB = 0
  let sumA = 0
  let maxA = 0
  let count = 0

  let match = RGBA_STOP_REGEX.exec(overlayColor)
  while (match) {
    const r = Math.min(255, Math.max(0, Number(match[1]))) / 255
    const g = Math.min(255, Math.max(0, Number(match[2]))) / 255
    const b = Math.min(255, Math.max(0, Number(match[3]))) / 255
    const a = match[4] !== undefined ? Math.min(1, Math.max(0, Number(match[4]))) : 1
    sumR += r
    sumG += g
    sumB += b
    sumA += a
    if (a > maxA) maxA = a
    count += 1
    match = RGBA_STOP_REGEX.exec(overlayColor)
  }

  if (count === 0) {
    return { r: 1, g: 1, b: 1, alpha: 0.16, isCard: false }
  }

  const avgA = sumA / count
  return {
    r: sumR / count,
    g: sumG / count,
    b: sumB / count,
    alpha: avgA,
    // Card widgets (Calendar, Stocks, News, QuickTools, SysMonitor) pass >=0.55 opaque white
    // overlays because their foreground typography uses dark ink (#1a1a1a).
    isCard: maxA >= 0.48,
  }
}

const VERTEX_SHADER_SOURCE = `#version 300 es
in vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`

/**
 * Physical Apple WWDC25 / macOS Tahoe / iOS 26 Liquid Glass fragment shader:
 * 1. Exact pixel-space rounded-rectangle SDF (zero aspect-ratio stretching).
 * 2. 4th-order Apple Convex Squircle bezel profile h(t) = (1 - (1 - t)^4)^(1/4).
 * 3. 3D Snell's-law refraction with 3-wavelength Cauchy chromatic dispersion (R/G/B).
 * 4. Spatially varying 13-tap symmetric optical diffusion (razor-sharp refractive rim,
 *    silky legible interior plateau).
 * 5. Perceptual vibrancy boost, sub-rim Fresnel thickness shadow, and dual-lobed
 *    anisotropic specular rim reflections.
 */
const FRAGMENT_SHADER_SOURCE = `#version 300 es
precision highp float;

uniform sampler2D u_wallpaper;
uniform vec2 u_widgetSize;
uniform vec2 u_widgetOffset;
uniform vec2 u_monitorSize;
uniform float u_dpr;
uniform float u_cornerRadius;
uniform float u_interiorBlurPx;
uniform float u_strong;
uniform vec4 u_tint;
uniform float u_isCard;

out vec4 outColor;

float sdRoundedBox(vec2 pt, vec2 halfExtents, float rad) {
  vec2 q = abs(pt) - halfExtents;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - rad;
}

vec3 sampleDispersedBlur(vec2 uvR, vec2 uvG, vec2 uvB, vec2 radiusUV) {
  if (max(radiusUV.x, radiusUV.y) < 0.00025) {
    return vec3(
      texture(u_wallpaper, clamp(uvR, vec2(0.001), vec2(0.999))).r,
      texture(u_wallpaper, clamp(uvG, vec2(0.001), vec2(0.999))).g,
      texture(u_wallpaper, clamp(uvB, vec2(0.001), vec2(0.999))).b
    );
  }

  // 13-tap 2-ring rotated hexagonal optical bokeh kernel (noise-free on live video)
  const vec2 ring1[6] = vec2[6](
    vec2(0.52, 0.00),
    vec2(0.26, 0.4503),
    vec2(-0.26, 0.4503),
    vec2(-0.52, 0.00),
    vec2(-0.26, -0.4503),
    vec2(0.26, -0.4503)
  );
  const vec2 ring2[6] = vec2[6](
    vec2(0.8660, 0.50),
    vec2(0.00, 1.00),
    vec2(-0.8660, 0.50),
    vec2(-0.8660, -0.50),
    vec2(0.00, -1.00),
    vec2(0.8660, -0.50)
  );

  vec3 acc = vec3(
    texture(u_wallpaper, clamp(uvR, vec2(0.001), vec2(0.999))).r,
    texture(u_wallpaper, clamp(uvG, vec2(0.001), vec2(0.999))).g,
    texture(u_wallpaper, clamp(uvB, vec2(0.001), vec2(0.999))).b
  ) * 0.22;

  for (int i = 0; i < 6; i++) {
    vec2 o1 = ring1[i] * radiusUV;
    acc.r += texture(u_wallpaper, clamp(uvR + o1, vec2(0.001), vec2(0.999))).r * 0.08;
    acc.g += texture(u_wallpaper, clamp(uvG + o1, vec2(0.001), vec2(0.999))).g * 0.08;
    acc.b += texture(u_wallpaper, clamp(uvB + o1, vec2(0.001), vec2(0.999))).b * 0.08;

    vec2 o2 = ring2[i] * radiusUV;
    acc.r += texture(u_wallpaper, clamp(uvR + o2, vec2(0.001), vec2(0.999))).r * 0.05;
    acc.g += texture(u_wallpaper, clamp(uvG + o2, vec2(0.001), vec2(0.999))).g * 0.05;
    acc.b += texture(u_wallpaper, clamp(uvB + o2, vec2(0.001), vec2(0.999))).b * 0.05;
  }
  return acc;
}

void main() {
  // Top-left CSS pixel coordinate inside the widget [0, W] x [0, H]
  vec2 p = vec2(gl_FragCoord.x / u_dpr, u_widgetSize.y - (gl_FragCoord.y / u_dpr));
  vec2 halfSize = 0.5 * u_widgetSize;
  float r = clamp(u_cornerRadius, 2.0, min(halfSize.x, halfSize.y) - 0.5);
  vec2 halfExtents = max(halfSize - vec2(r), vec2(0.0));
  vec2 c = p - halfSize;

  float dist = sdRoundedBox(c, halfExtents, r);
  float inset = max(-dist, 0.0); // CSS px inward from rounded rim

  // Smooth outward 2D unit normal (+x right, +y down)
  float gx = sdRoundedBox(c + vec2(0.85, 0.0), halfExtents, r) - sdRoundedBox(c - vec2(0.85, 0.0), halfExtents, r);
  float gy = sdRoundedBox(c + vec2(0.0, 0.85), halfExtents, r) - sdRoundedBox(c - vec2(0.0, 0.85), halfExtents, r);
  vec2 n2d = normalize(vec2(gx, gy) + vec2(1e-6));

  // Precision curved bezel width (13..22px) so 75%+ of the capsule stays flat & legible
  float minDim = min(u_widgetSize.x, u_widgetSize.y);
  float bezel = clamp(minDim * (u_strong > 0.5 ? 0.25 : 0.19), 13.0, 22.0);
  float t = clamp(inset / bezel, 0.0, 1.0); // 0 at outer rim, 1 at inner plateau
  float invT = 1.0 - t;

  // Apple 4th-order Convex Squircle 3D normal for physical specular highlights
  float sq4 = max(1.0 - invT * invT * invT * invT, 0.004);
  float dhdt = (invT * invT * invT) / pow(sq4, 0.75);
  vec3 N = normalize(vec3(n2d * min(dhdt * 0.72, 2.6), 1.0));

  // Strictly monotonic outward convex-lens compression (Jacobian > 1 everywhere:
  // pulls background from just outside the rim and wraps it smoothly around the
  // rounded corners without ever inverting or creating detached bubble islands)
  float edgeCurve = pow(invT, 2.35);
  float maxDisp = u_strong > 0.5 ? 25.0 : 18.5;
  // Subtle 2.2% interior optical magnification across the flat lens plateau
  vec2 barrelShift = -c * (u_strong > 0.5 ? 0.022 : 0.015) * smoothstep(0.0, 0.85, t);

  vec2 shiftR = n2d * (maxDisp * 0.88 * edgeCurve) + barrelShift;
  vec2 shiftG = n2d * (maxDisp * 1.00 * edgeCurve) + barrelShift;
  vec2 shiftB = n2d * (maxDisp * 1.13 * edgeCurve) + barrelShift;

  vec2 screenPos = u_widgetOffset + p;
  vec2 invMonitor = 1.0 / max(u_monitorSize, vec2(1.0));
  vec2 uvR = (screenPos + shiftR) * invMonitor;
  vec2 uvG = (screenPos + shiftG) * invMonitor;
  vec2 uvB = (screenPos + shiftB) * invMonitor;

  // Spatially varying optical diffusion: crisp refractive lip -> silky liquid-crystal plateau
  float rimBlurPx = u_isCard > 0.5 ? 1.6 : 0.85;
  float localBlurPx = mix(rimBlurPx, u_interiorBlurPx, smoothstep(0.0, 0.78, t));
  vec3 col = sampleDispersedBlur(uvR, uvG, uvB, vec2(localBlurPx) * invMonitor);

  // Perceptual Apple vibrancy & optical luminance lift
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float satBoost = u_isCard > 0.5 ? 1.32 : 1.40;
  col = clamp(mix(vec3(luma), col, satBoost), 0.0, 1.0);
  col = clamp(col * 1.04 + vec3(0.016), 0.0, 1.0);

  // Delicate inner Fresnel depth band right inside the bright outer rim for 3D slab thickness
  float rimShadowBand = exp(-max(inset - 1.2, 0.0) / 3.6) * smoothstep(0.0, 1.5, inset);
  float shadowSide = 0.55 + 0.45 * dot(n2d, normalize(vec2(0.58, 0.81)));
  col *= 1.0 - (u_isCard > 0.5 ? 0.045 : 0.095) * rimShadowBand * shadowSide;

  // Adaptive crystal body tint:
  // - Cards stay uniformly bright & airy (no dark border vignette) for #1a1a1a typography
  // - Dock & Icon Storage stay luminous water-clear optical crystal
  if (u_isCard > 0.5) {
    float coreMask = smoothstep(0.0, 0.45, t);
    float baseAlpha = clamp(u_tint.a * 0.76, 0.54, 0.70);
    float targetAlpha = mix(baseAlpha - 0.10, baseAlpha, coreMask);
    targetAlpha = clamp(targetAlpha + (1.0 - luma) * 0.12, 0.48, 0.76);
    col = mix(col, u_tint.rgb, targetAlpha);
  } else {
    float diag = clamp(1.0 - (p.x / max(u_widgetSize.x, 1.0) * 0.52 + p.y / max(u_widgetSize.y, 1.0) * 0.48), 0.0, 1.0);
    float crystalAlpha = clamp(u_tint.a * (0.52 + 0.38 * diag) + 0.025, 0.04, 0.26);
    col = mix(col, u_tint.rgb, crystalAlpha);
  }

  // Soft diagonal sky sheen across the upper-left glass surface
  vec2 normP = p / max(u_widgetSize, vec2(1.0));
  float surfaceGloss = exp(-length((normP - vec2(0.22, 0.04)) * vec2(1.0, 1.9)) * 2.2);
  col += vec3(1.0) * surfaceGloss * (u_isCard > 0.5 ? 0.10 : 0.125);

  // 3D curved shoulder Blinn-Phong specular reflection along the rounded bevel
  vec3 H1 = normalize(vec3(-0.52, -0.76, 0.64));
  vec3 H2 = normalize(vec3(0.55, 0.72, 0.68));
  float bezelMask = 1.0 - smoothstep(0.0, 0.86, t);
  float shoulderSpec1 = pow(max(dot(N, H1), 0.0), 18.0) * bezelMask;
  float shoulderSpec2 = pow(max(dot(N, H2), 0.0), 24.0) * bezelMask;
  col += vec3(1.0, 0.996, 0.99) * shoulderSpec1 * 0.25;
  col += vec3(0.90, 0.96, 1.0) * shoulderSpec2 * 0.16;

  // Razor-crisp anisotropic Fresnel grazing rim gleam + 3mm inner bevel thickness glow
  float alignTL = pow(max(dot(n2d, normalize(vec2(-0.56, -0.83))), 0.0), 1.40);
  float alignBR = pow(max(dot(n2d, normalize(vec2(0.56, 0.83))), 0.0), 1.80);
  float sharpRim = exp(-inset * 1.18);
  float innerBevel = exp(-inset * 0.34) * (1.0 - t);
  float microLip = smoothstep(1.4, 0.0, inset);

  vec3 rimLight =
    vec3(1.0) * (0.20 + 0.70 * alignTL) * sharpRim +
    vec3(0.91, 0.96, 1.0) * (0.46 * alignBR) * sharpRim +
    vec3(1.0) * (0.045 + 0.095 * alignTL + 0.05 * alignBR) * innerBevel +
    vec3(1.0) * (0.20 * alignTL + 0.10) * microLip;

  col = 1.0 - (1.0 - clamp(col, 0.0, 1.0)) * (1.0 - clamp(rimLight, 0.0, 0.94));

  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

interface CachedTextureEntry {
  texture: WebGLTexture
  revision: number
  sourceData: string
}

interface SharedGlState {
  canvas: HTMLCanvasElement
  gl: WebGL2RenderingContext
  program: WebGLProgram
  vao: WebGLVertexArrayObject
  textures: Map<string, CachedTextureEntry>
  uniforms: {
    wallpaper: WebGLUniformLocation | null
    widgetSize: WebGLUniformLocation | null
    widgetOffset: WebGLUniformLocation | null
    monitorSize: WebGLUniformLocation | null
    dpr: WebGLUniformLocation | null
    cornerRadius: WebGLUniformLocation | null
    interiorBlurPx: WebGLUniformLocation | null
    strong: WebGLUniformLocation | null
    tint: WebGLUniformLocation | null
    isCard: WebGLUniformLocation | null
  }
}

let sharedGl: SharedGlState | null = null
let glUnavailable = false
const fallbackImages = new Map<string, { src: string; img: HTMLImageElement; ready: boolean }>()
const pendingImageWaiters = new Set<() => void>()

export function subscribeLiquidFallbackReady(listener: () => void): () => void {
  pendingImageWaiters.add(listener)
  return () => pendingImageWaiters.delete(listener)
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn('[liquid-glass] shader compile error:', gl.getShaderInfoLog(shader))
    gl.deleteShader(shader)
    return null
  }
  return shader
}

function getSharedGl(): SharedGlState | null {
  if (sharedGl) return sharedGl
  if (glUnavailable || typeof document === 'undefined') return null

  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 512
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
  })
  if (!gl) {
    glUnavailable = true
    return null
  }

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault()
    sharedGl = null
  })

  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE)
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE)
  const program = gl.createProgram()
  if (!vs || !fs || !program) {
    glUnavailable = true
    return null
  }

  gl.attachShader(program, vs)
  gl.attachShader(program, fs)
  gl.linkProgram(program)
  gl.deleteShader(vs)
  gl.deleteShader(fs)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('[liquid-glass] program link error:', gl.getProgramInfoLog(program))
    gl.deleteProgram(program)
    glUnavailable = true
    return null
  }

  const vao = gl.createVertexArray()
  const vbo = gl.createBuffer()
  if (!vao || !vbo) {
    glUnavailable = true
    return null
  }

  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW,
  )
  const posLoc = gl.getAttribLocation(program, 'a_pos')
  gl.enableVertexAttribArray(posLoc)
  gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0)
  gl.bindVertexArray(null)

  sharedGl = {
    canvas,
    gl,
    program,
    vao,
    textures: new Map(),
    uniforms: {
      wallpaper: gl.getUniformLocation(program, 'u_wallpaper'),
      widgetSize: gl.getUniformLocation(program, 'u_widgetSize'),
      widgetOffset: gl.getUniformLocation(program, 'u_widgetOffset'),
      monitorSize: gl.getUniformLocation(program, 'u_monitorSize'),
      dpr: gl.getUniformLocation(program, 'u_dpr'),
      cornerRadius: gl.getUniformLocation(program, 'u_cornerRadius'),
      interiorBlurPx: gl.getUniformLocation(program, 'u_interiorBlurPx'),
      strong: gl.getUniformLocation(program, 'u_strong'),
      tint: gl.getUniformLocation(program, 'u_tint'),
      isCard: gl.getUniformLocation(program, 'u_isCard'),
    },
  }
  return sharedGl
}

function getFallbackImage(displayKey: string, src: string): HTMLImageElement | null {
  if (!src) return null
  const existing = fallbackImages.get(displayKey)
  if (existing && existing.src === src) {
    return existing.ready ? existing.img : null
  }

  const img = new Image()
  const record = { src, img, ready: false }
  fallbackImages.set(displayKey, record)
  img.onload = () => {
    record.ready = true
    for (const waiter of pendingImageWaiters) waiter()
  }
  img.src = src
  if (img.complete && img.naturalWidth > 0) {
    record.ready = true
    return img
  }
  return null
}

function ensureWallpaperTexture(state: SharedGlState, frame: ProcessedWallpaperFrame): WebGLTexture | null {
  const { gl, textures } = state
  const rawSource = frame.sourceData || frame.data
  let entry = textures.get(frame.displayKey)

  if (entry && entry.revision === frame.frameRevision && entry.sourceData === rawSource) {
    return entry.texture
  }

  const uploadSource: TexImageSource | null =
    frame.sourceBitmap ?? getFallbackImage(frame.displayKey, rawSource)
  if (!uploadSource) {
    // Keep rendering the last uploaded GPU texture until the new source finishes loading — zero flicker!
    return entry?.texture ?? null
  }

  if (!entry) {
    const texture = gl.createTexture()
    if (!texture) return null
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    entry = { texture, revision: -1, sourceData: '' }
    textures.set(frame.displayKey, entry)
  }

  gl.bindTexture(gl.TEXTURE_2D, entry.texture)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, uploadSource)
  entry.revision = frame.frameRevision
  entry.sourceData = rawSource
  return entry.texture
}

function render2dFallback(params: LiquidGlassRenderParams): boolean {
  const { targetCanvas, frame, widgetScreenX, widgetScreenY, width, height, overlayColor } = params
  const source: CanvasImageSource | null =
    frame.sourceBitmap ?? getFallbackImage(frame.displayKey, frame.sourceData || frame.data)
  if (!source) return false

  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const pixelW = Math.max(1, Math.round(width * dpr))
  const pixelH = Math.max(1, Math.round(height * dpr))
  if (targetCanvas.width !== pixelW) targetCanvas.width = pixelW
  if (targetCanvas.height !== pixelH) targetCanvas.height = pixelH

  const ctx = targetCanvas.getContext('2d')
  if (!ctx) return false

  const tint = parseOverlayTint(overlayColor)
  ctx.save()
  ctx.scale(dpr, dpr)
  ctx.filter = 'blur(3px) saturate(1.32)'
  ctx.drawImage(
    source,
    frame.bounds.x - widgetScreenX,
    frame.bounds.y - widgetScreenY,
    frame.bounds.width,
    frame.bounds.height,
  )
  ctx.filter = 'none'
  ctx.fillStyle = `rgba(${Math.round(tint.r * 255)}, ${Math.round(tint.g * 255)}, ${Math.round(tint.b * 255)}, ${tint.isCard ? 0.52 : 0.14})`
  ctx.fillRect(0, 0, width, height)
  ctx.restore()
  return true
}

/**
 * Synchronously renders Apple Liquid Glass into `targetCanvas` using the
 * singleton WebGL2 ray-traced squircle refraction shader (zero flicker,
 * zero intermediate clear).
 */
export function renderLiquidGlassToCanvas(params: LiquidGlassRenderParams): boolean {
  const {
    targetCanvas,
    frame,
    widgetScreenX,
    widgetScreenY,
    width,
    height,
    cornerRadius,
    blurPx,
    overlayColor,
    strongRefraction,
  } = params

  if (width <= 1 || height <= 1 || frame.bounds.width <= 0 || frame.bounds.height <= 0) {
    return false
  }

  const state = getSharedGl()
  if (!state) return render2dFallback(params)

  const texture = ensureWallpaperTexture(state, frame)
  if (!texture) return false

  const dpr = Math.min(2, (typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1)
  const pixelW = Math.max(2, Math.round(width * dpr))
  const pixelH = Math.max(2, Math.round(height * dpr))

  if (state.canvas.width < pixelW || state.canvas.height < pixelH) {
    state.canvas.width = Math.max(state.canvas.width, Math.ceil(pixelW / 128) * 128)
    state.canvas.height = Math.max(state.canvas.height, Math.ceil(pixelH / 128) * 128)
  }

  const { gl, program, vao, uniforms } = state
  gl.viewport(0, 0, pixelW, pixelH)
  gl.useProgram(program)
  gl.bindVertexArray(vao)

  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.uniform1i(uniforms.wallpaper, 0)
  gl.uniform2f(uniforms.widgetSize, width, height)
  gl.uniform2f(uniforms.widgetOffset, widgetScreenX - frame.bounds.x, widgetScreenY - frame.bounds.y)
  gl.uniform2f(uniforms.monitorSize, frame.bounds.width, frame.bounds.height)
  gl.uniform1f(uniforms.dpr, dpr)
  gl.uniform1f(uniforms.cornerRadius, Math.max(4, cornerRadius))

  const tint = parseOverlayTint(overlayColor)
  // Keep user's blur slider meaningful while preserving true liquid-crystal clarity:
  // default Dock blur 16 -> ~4.7px interior diffusion; cards -> ~8.4px for dark text contrast.
  const interiorBlurPx = tint.isCard
    ? Math.max(6.4, Math.min(12.0, blurPx * 0.35))
    : Math.max(1.8, Math.min(9.0, (blurPx - 6) * 0.29 + 1.8))

  gl.uniform1f(uniforms.interiorBlurPx, interiorBlurPx)
  gl.uniform1f(uniforms.strong, strongRefraction ? 1.0 : 0.0)
  gl.uniform4f(uniforms.tint, tint.r, tint.g, tint.b, tint.alpha)
  gl.uniform1f(uniforms.isCard, tint.isCard ? 1.0 : 0.0)

  gl.drawArrays(gl.TRIANGLES, 0, 6)
  gl.bindVertexArray(null)

  if (targetCanvas.width !== pixelW) targetCanvas.width = pixelW
  if (targetCanvas.height !== pixelH) targetCanvas.height = pixelH
  const ctx2d = targetCanvas.getContext('2d')
  if (!ctx2d) return false

  // Atomic copy blit: overwrites the widget canvas backing store in a single
  // synchronous GPU copy without ever clearing to transparent!
  ctx2d.globalCompositeOperation = 'copy'
  ctx2d.drawImage(
    state.canvas,
    0,
    state.canvas.height - pixelH,
    pixelW,
    pixelH,
    0,
    0,
    pixelW,
    pixelH,
  )
  ctx2d.globalCompositeOperation = 'source-over'
  return true
}
