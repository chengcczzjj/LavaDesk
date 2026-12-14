import type { ProcessedWallpaperFrame } from '../canvas/wallpaperFrameStore'

export interface ParsedOverlayTint {
  r: number
  g: number
  b: number
  alpha: number
  isCard: boolean
  isDarkCard: boolean
}

export interface LiquidGlassRenderParams {
  targetCanvas: HTMLCanvasElement
  frame: ProcessedWallpaperFrame
  /** Widget screen-space top-left X (window.screenX + rect.left) */
  widgetScreenX: number
  /** Widget screen-space top-left Y (window.screenY + rect.top) */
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
 * Extract alpha-weighted RGB tint and opacity from either an `rgba(...)` color
 * or a multi-stop `linear-gradient(...)` overlay string so zero-alpha stops
 * never pollute clear glass with disabled tint colors.
 */
export function parseOverlayTint(overlayColor: string): ParsedOverlayTint {
  RGBA_STOP_REGEX.lastIndex = 0
  let weightedR = 0
  let weightedG = 0
  let weightedB = 0
  let sumA = 0
  let maxA = 0
  let count = 0

  let match = RGBA_STOP_REGEX.exec(overlayColor)
  while (match) {
    const r = Math.min(255, Math.max(0, Number(match[1]))) / 255
    const g = Math.min(255, Math.max(0, Number(match[2]))) / 255
    const b = Math.min(255, Math.max(0, Number(match[3]))) / 255
    const a = match[4] !== undefined ? Math.min(1, Math.max(0, Number(match[4]))) : 1
    weightedR += r * a
    weightedG += g * a
    weightedB += b * a
    sumA += a
    if (a > maxA) maxA = a
    count += 1
    match = RGBA_STOP_REGEX.exec(overlayColor)
  }

  if (count === 0) {
    return { r: 1, g: 1, b: 1, alpha: 0.14, isCard: false, isDarkCard: false }
  }

  const r = sumA > 1e-5 ? weightedR / sumA : 1
  const g = sumA > 1e-5 ? weightedG / sumA : 1
  const b = sumA > 1e-5 ? weightedB / sumA : 1
  const avgA = sumA / count
  const tintLuma = 0.2126 * r + 0.7152 * g + 0.0722 * b
  const highAlpha = maxA >= 0.48
  return {
    r,
    g,
    b,
    alpha: avgA,
    // Card widgets (Calendar, Stocks, News, QuickTools, SysMonitor, popover menus) pass >=0.48
    // overlays for high text legibility, matching Apple SwiftUI `.glassEffect(.regular)`.
    isCard: highAlpha,
    isDarkCard: highAlpha && tintLuma < 0.42,
  }
}

const FULLSCREEN_VERTEX_SHADER_SOURCE = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`

/**
 * True separable 1D Gaussian blur pass (used horizontally then vertically,
 * ported from iyinchao/liquid-glass-studio `fragment-bg-hblur.glsl` / `vblur.glsl`).
 * Executed once per wallpaper frame revision per display FBO — zero per-widget blur cost.
 */
const BLUR_FRAGMENT_SHADER_SOURCE = `#version 300 es
precision highp float;

in vec2 v_uv;
uniform sampler2D u_inputTex;
uniform vec2 u_stepUV;
uniform int u_radius;
uniform float u_sigma;

out vec4 fragColor;

void main() {
  float invTwoSigmaSq = 0.5 / max(u_sigma * u_sigma, 1e-4);
  vec3 acc = texture(u_inputTex, v_uv).rgb;
  float totalWeight = 1.0;

  for (int i = 1; i <= 16; i++) {
    if (i > u_radius) break;
    float fi = float(i);
    float w = exp(-fi * fi * invTwoSigmaSq);
    vec2 off = u_stepUV * fi;
    acc += texture(u_inputTex, clamp(v_uv + off, vec2(0.001), vec2(0.999))).rgb * w;
    acc += texture(u_inputTex, clamp(v_uv - off, vec2(0.001), vec2(0.999))).rgb * w;
    totalWeight += 2.0 * w;
  }

  fragColor = vec4(acc / totalWeight, 1.0);
}
`

/**
 * Multi-pass Apple WWDC25 / iOS 26.1 / macOS Tahoe Liquid Glass fragment shader,
 * faithfully synthesized from the top open-source WebGL2 implementations:
 * - `iyinchao/liquid-glass-studio`: Snell's-law inward convex bezel refraction
 *   (`safeAsin((1 - inset/refThickness)^2)` -> `-refractN * tan(thetaT - thetaI)`),
 *   CIE LCH (`SRGB_TO_LCH` / `LCH_TO_SRGB`) perceptual Lightness + Chroma Fresnel
 *   and dual-opposite rim glare.
 * - `0kzh/glisse` (measured at 3x Retina against real iOS 26.1 `.glassEffect(.clear)`
 *   & `.glassEffect(.regular)`): crease-free inner corner turning radius
 *   `turn = max(radius, refThickness)`, 7-tap continuous spectral dispersion,
 *   Apple `.clear` vs `.regular` optical separation, `1.22px` anisotropic `|nx + ny|`
 *   specular rim highlight, and `0.55px` subtle off-axis edge definition.
 */
const LIQUID_FRAGMENT_SHADER_SOURCE = `#version 300 es
precision highp float;

uniform sampler2D u_rawBg;
uniform sampler2D u_clearBlurBg;
uniform sampler2D u_regularBlurBg;
uniform vec2 u_widgetSize;
uniform vec2 u_widgetOffset;
uniform vec2 u_monitorSize;
uniform float u_dpr;
uniform float u_cornerRadius;
uniform float u_frostMix;
uniform float u_strong;
uniform vec4 u_tint;
uniform float u_isCard;

out vec4 outColor;

// ---- CIE LCH perceptual color space (iyinchao/liquid-glass-studio lib/color.glsl) ----
const vec3 D65_WHITE = vec3(0.95045592705, 1.0, 1.08905775076);
const mat3 RGB_TO_XYZ_M = mat3(
  0.4124, 0.3576, 0.1805,
  0.2126, 0.7152, 0.0722,
  0.0193, 0.1192, 0.9505
);
const mat3 XYZ_TO_RGB_M = mat3(
   3.2406255, -1.537208 , -0.4986286,
  -0.9689307,  1.8757561,  0.0415175,
   0.0557101, -0.2040211,  1.0569959
);

float uncompandSrgb(float a) {
  return a > 0.04045 ? pow((a + 0.055) / 1.055, 2.4) : a / 12.92;
}

float compandRgb(float a) {
  return a <= 0.0031308 ? 12.92 * a : 1.055 * pow(max(a, 0.0), 0.41666666666) - 0.055;
}

float xyzToLabF(float x) {
  return x > 0.00885645167 ? pow(x, 0.333333333) : 7.78703703704 * x + 0.13793103448;
}

float labToXyzF(float x) {
  return x > 0.206897 ? x * x * x : 0.12841854934 * (x - 0.137931034);
}

vec3 SRGB_TO_LCH(vec3 srgb) {
  vec3 c = clamp(srgb, 0.0, 1.0);
  vec3 lin = vec3(uncompandSrgb(c.r), uncompandSrgb(c.g), uncompandSrgb(c.b));
  vec3 xyz = (lin * RGB_TO_XYZ_M) / D65_WHITE;
  vec3 f = vec3(xyzToLabF(xyz.x), xyzToLabF(xyz.y), xyzToLabF(xyz.z));
  vec3 lab = vec3(116.0 * f.y - 16.0, 500.0 * (f.x - f.y), 200.0 * (f.y - f.z));
  return vec3(lab.x, sqrt(dot(lab.yz, lab.yz)), atan(lab.z, lab.y) * 57.2957795131);
}

vec3 LCH_TO_SRGB(vec3 lch) {
  float rad = lch.z * 0.01745329251;
  vec3 lab = vec3(lch.x, lch.y * cos(rad), lch.y * sin(rad));
  float w = (lab.x + 16.0) / 116.0;
  vec3 xyz = D65_WHITE * vec3(
    labToXyzF(w + lab.y / 500.0),
    labToXyzF(w),
    labToXyzF(w - lab.z / 200.0)
  );
  vec3 lin = xyz * XYZ_TO_RGB_M;
  return clamp(vec3(compandRgb(lin.r), compandRgb(lin.g), compandRgb(lin.b)), 0.0, 1.0);
}

float safeAsin(float x) {
  return asin(clamp(x, -1.0, 1.0));
}

float sdRoundedBox(vec2 pt, vec2 halfExtents, float rad) {
  vec2 q = abs(pt) - halfExtents;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - rad;
}

vec3 readLayeredBackdrop(vec2 uv, float rawWeight, float regularWeight) {
  vec2 cuv = clamp(uv, vec2(0.0015), vec2(0.9985));
  vec3 clearCol = texture(u_clearBlurBg, cuv).rgb;
  if (rawWeight > 0.001) {
    vec3 rawCol = texture(u_rawBg, cuv).rgb;
    clearCol = mix(clearCol, rawCol, rawWeight);
  }
  if (regularWeight > 0.001) {
    vec3 regCol = texture(u_regularBlurBg, cuv).rgb;
    clearCol = mix(clearCol, regCol, regularWeight);
  }
  return clearCol;
}

// 7-tap continuous spectral dispersion integration (0kzh/glisse optics.ts + iyinchao getTextureDispersion)
vec3 sampleDispersedBlur(vec2 baseUV, vec2 spreadUV, float rawWeight, float regularWeight) {
  if (dot(spreadUV, spreadUV) < 1e-9) {
    return readLayeredBackdrop(baseUV, rawWeight, regularWeight);
  }
  vec3 a = readLayeredBackdrop(baseUV + spreadUV, rawWeight, regularWeight);
  vec3 b = readLayeredBackdrop(baseUV + spreadUV * 0.6667, rawWeight, regularWeight);
  vec3 c = readLayeredBackdrop(baseUV + spreadUV * 0.3333, rawWeight, regularWeight);
  vec3 d = readLayeredBackdrop(baseUV, rawWeight, regularWeight);
  vec3 e = readLayeredBackdrop(baseUV - spreadUV * 0.3333, rawWeight, regularWeight);
  vec3 f = readLayeredBackdrop(baseUV - spreadUV * 0.6667, rawWeight, regularWeight);
  vec3 g = readLayeredBackdrop(baseUV - spreadUV, rawWeight, regularWeight);

  return vec3(
    (a.r + b.r * 0.6667 + c.r * 0.3333) * 0.5,
    (b.g * 0.3333 + c.g * 0.6667 + d.g + e.g * 0.6667 + f.g * 0.3333) / 3.0,
    (e.b * 0.3333 + f.b * 0.6667 + g.b) * 0.5
  );
}

void main() {
  // CSS pixel coordinate inside the widget [0, W] x [0, H], top-left origin (+x right, +y down)
  vec2 p = vec2(gl_FragCoord.x / u_dpr, u_widgetSize.y - (gl_FragCoord.y / u_dpr));
  vec2 halfSize = 0.5 * u_widgetSize;
  float r = clamp(u_cornerRadius, 2.0, min(halfSize.x, halfSize.y) - 0.25);
  vec2 halfExtents = max(halfSize - vec2(r), vec2(0.0));
  vec2 c = p - halfSize;

  float dist = sdRoundedBox(c, halfExtents, r);
  float inset = max(-dist, 0.0); // exact CSS px inward from widget's rounded border

  // Exact boundary outward normal for crisp rim speculars
  vec2 qRim = abs(c) - halfSize + vec2(r);
  vec2 rimN = (qRim.x > 0.0 && qRim.y > 0.0)
    ? sign(c) * normalize(qRim + vec2(1e-6))
    : (qRim.x > qRim.y ? vec2(sign(c.x), 0.0) : vec2(0.0, sign(c.y)));

  // Bezel thickness (iyinchao refThickness = 20..30px; 0kzh/glisse depth = min(0.30 * minDim, 32px),
  // capped at 0.44 * minDim so compact 48px spherical buttons also form a smooth convex droplet)
  float minDim = min(u_widgetSize.x, u_widgetSize.y);
  float refThickness = min(clamp(minDim * (u_strong > 0.5 ? 0.31 : 0.24), 11.0, 32.0), max(4.0, minDim * 0.44));

  // Crease-free refraction normal (0kzh/glisse lens.ts 'turn = max(radius, depth)'):
  // prevents 45-degree medial-axis corner seams whenever refThickness > cornerRadius!
  float turn = clamp(max(r, refThickness), 2.0, min(halfSize.x, halfSize.y) - 0.25);
  vec2 qTurn = abs(c) - halfSize + vec2(turn);
  vec2 refractN = (qTurn.x > 0.0 && qTurn.y > 0.0)
    ? sign(c) * normalize(qTurn + vec2(1e-6))
    : (qTurn.x > qTurn.y ? vec2(sign(c.x), 0.0) : vec2(0.0, sign(c.y)));

  // Physical Snell's-law inward convex bezel profile (iyinchao/liquid-glass-studio STEP 9)
  float xRatio = clamp(1.0 - inset / refThickness, 0.0, 1.0);
  float thetaI = safeAsin(xRatio * xRatio);
  float refFactor = u_strong > 0.5 ? 1.46 : 1.41;
  float thetaT = safeAsin(sin(thetaI) / refFactor);
  float edgeFactor = inset >= refThickness ? 0.0 : max(0.0, -tan(thetaT - thetaI));

  // Inward (-refractN) convex lens magnification + liquid meniscus edge reflection
  float maxPullPx = refThickness * (u_strong > 0.5 ? 1.88 : 1.56);
  float pullPx = maxPullPx * edgeFactor;

  // Subtle central convex lens dome zoom (1.024x on Dock, 1.015x on panels, 0kzh/glisse 'zoom')
  float domeZoom = u_strong > 0.5 ? 0.024 : 0.015;
  vec2 zoomShiftPx = -c * domeZoom * smoothstep(0.0, refThickness * 0.75, inset);

  vec2 invMonitor = 1.0 / max(u_monitorSize, vec2(1.0));
  vec2 baseSamplePx = u_widgetOffset + p - refractN * pullPx + zoomShiftPx;
  vec2 baseUV = baseSamplePx * invMonitor;

  // Spectral dispersion vector (~14% spread across 7 wavelengths along the refractive pull)
  float dispersionRatio = u_strong > 0.5 ? 0.145 : 0.125;
  vec2 spreadUV = (-refractN * (pullPx * dispersionRatio)) * invMonitor;

  // Optical clarity layering:
  // - '.clear' glass (Dock, Icon Storage, Orb): silky ~2.4px optical water interior (u_clearBlurBg),
  //   blending crisp raw texture along the outermost 7px meniscus lip for jewel sharpness.
  // - '.regular' cards (Calendar, News, Stocks, SysMonitor, QuickTools): refracting crystal rim
  //   transitioning smoothly into silky 16px Gaussian interior plateau for text legibility.
  float bezelProgress = clamp(inset / refThickness, 0.0, 1.0);
  float rawLipWeight = (1.0 - u_isCard) * 0.56 * (1.0 - smoothstep(0.0, 7.0, inset));
  float regularPlateauWeight = u_isCard > 0.5
    ? mix(0.20, u_frostMix, smoothstep(0.0, 0.72, bezelProgress))
    : u_frostMix * smoothstep(0.0, 0.65, bezelProgress);

  vec3 col = sampleDispersedBlur(baseUV, spreadUV, rawLipWeight, regularPlateauWeight);

  // Apple SwiftUI '.glassEffect()' vibrancy lift (0kzh/glisse '--lg-saturate: 1.5')
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float satBoost = u_isCard > 0.5 ? 1.48 : 1.40;
  col = clamp(mix(vec3(luma), col, satBoost), 0.0, 1.0);

  // Adaptive material body tint (supports light regular cards, dark regular cards, and clear/tinted capsules):
  float tintLuma = dot(u_tint.rgb, vec3(0.2126, 0.7152, 0.0722));
  if (u_isCard > 0.5) {
    float cardCore = smoothstep(0.0, 0.52, bezelProgress);
    float cardAlpha = mix(0.22, clamp(u_tint.a * 0.74, 0.52, 0.68), cardCore);
    float contrastAssist = tintLuma < 0.42 ? luma * 0.12 : (1.0 - luma) * 0.10;
    cardAlpha = clamp(cardAlpha + contrastAssist * cardCore, 0.20, 0.74);
    col = mix(col, u_tint.rgb, cardAlpha);
  } else {
    float colorChroma = max(max(u_tint.r, u_tint.g), u_tint.b) - min(min(u_tint.r, u_tint.g), u_tint.b);
    float clearAlpha = (colorChroma > 0.08 || tintLuma < 0.55)
      ? clamp(u_tint.a * 0.60, 0.03, 0.26)
      : clamp(u_tint.a * 0.48 + 0.008, 0.015, 0.14);
    col = mix(col, u_tint.rgb, clearAlpha);
  }

  // Subtle internal meniscus depth line just inside the refractive caustic (inset ~ 2..6px)
  float meniscusShade = exp(-pow((inset - 2.6) / 2.4, 2.0)) * smoothstep(0.4, 2.0, inset);
  col *= 1.0 - (u_isCard > 0.5 ? 0.035 : 0.060) * meniscusShade;

  // CIE LCH perceptual Fresnel edge lift (iyinchao/liquid-glass-studio STEP 9)
  float fresnelFactor = clamp(pow(max(1.20 - inset * 0.185, 0.0), 5.0), 0.0, 1.0);
  if (fresnelFactor > 0.001) {
    vec3 fresnelLCH = SRGB_TO_LCH(col);
    fresnelLCH.x = clamp(fresnelLCH.x + 22.0 * fresnelFactor, 0.0, 100.0);
    col = mix(col, LCH_TO_SRGB(fresnelLCH), fresnelFactor * 0.24);
  }

  // Anisotropic iOS 26.1 diagonal rim geometry ('0kzh/glisse' measured at 3x Retina:
  // 'facing = |nx + ny|' lights the entire Top & Left edges + Top-Left corner, fades softly
  // at off-axis Top-Right & Bottom-Left corners, and reflects at 0.80x on Bottom & Right!)
  float diagSum = rimN.x + rimN.y; // negative on Top & Left, positive on Bottom & Right
  float facingMag = abs(diagSum);
  float isOppositeSide = step(0.0, diagSum); // 0.0 on Top/Left key light, 1.0 on Bottom/Right reflection
  float sideGain = mix(1.0, 0.80, isOppositeSide);
  float angularGlare = mix(0.14, 1.0, pow(clamp(facingMag, 0.0, 1.0), 1.32)) * sideGain;

  // CIE LCH perceptual directional glare (iyinchao/liquid-glass-studio: L += 135, C += 28)
  float glareGeo = clamp(pow(max(1.18 - inset * 0.21, 0.0), 5.0), 0.0, 1.0);
  float glareStrength = angularGlare * glareGeo * 0.88;
  if (glareStrength > 0.001) {
    vec3 glareLCH = SRGB_TO_LCH(col);
    glareLCH.x = clamp(glareLCH.x + 132.0 * glareStrength, 0.0, 116.0);
    glareLCH.y = max(0.0, glareLCH.y + 26.0 * glareStrength);
    col = mix(col, LCH_TO_SRGB(glareLCH), clamp(glareStrength * 0.78, 0.0, 0.88));
  }

  // Razor-thin 1.22px iOS 26.1 specular rim line ('0kzh/glisse' RIM_WIDTH = 1.22px)
  // slightly wider at the two lit corners ('sqrt(max(1.0, facingMag))')
  float rimWidth = 1.28 * sqrt(max(1.0, facingMag));
  float rimAlong = clamp(inset / rimWidth, 0.0, 1.0);
  float sharpRimLine = (1.0 - pow(rimAlong, 1.5)) * angularGlare;
  float rimShine = mix(u_isCard > 0.5 ? 0.58 : 0.68, 0.38, luma);
  col = mix(col, vec3(1.0), clamp(sharpRimLine * rimShine, 0.0, 0.88));

  // Delicate 0.65px off-axis dark/glass hairline contour ('0kzh/glisse' --lg-edge / iyinchao darkEdge)
  // so unlit Top-Right & Bottom-Left corners stay crisp even over bright white wallpapers
  float offAxisEdge = (1.0 - clamp(facingMag, 0.0, 1.0)) * (1.0 - smoothstep(0.0, 0.85, inset));
  float edgeHairline = mix(0.08, 0.16, luma) * offAxisEdge;
  col *= 1.0 - edgeHairline;

  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

interface FboTarget {
  texture: WebGLTexture
  fbo: WebGLFramebuffer
  width: number
  height: number
}

interface CachedDisplayEntry {
  rawTexture: WebGLTexture
  clearTemp: FboTarget
  clearBlur: FboTarget
  regularTemp: FboTarget
  regularBlur: FboTarget
  revision: number
  sourceData: string
  srcWidth: number
  srcHeight: number
}

interface SharedGlState {
  canvas: HTMLCanvasElement
  gl: WebGL2RenderingContext
  vao: WebGLVertexArrayObject
  blurProgram: WebGLProgram
  blurUniforms: {
    inputTex: WebGLUniformLocation | null
    stepUV: WebGLUniformLocation | null
    radius: WebGLUniformLocation | null
    sigma: WebGLUniformLocation | null
  }
  liquidProgram: WebGLProgram
  liquidUniforms: {
    rawBg: WebGLUniformLocation | null
    clearBlurBg: WebGLUniformLocation | null
    regularBlurBg: WebGLUniformLocation | null
    widgetSize: WebGLUniformLocation | null
    widgetOffset: WebGLUniformLocation | null
    monitorSize: WebGLUniformLocation | null
    dpr: WebGLUniformLocation | null
    cornerRadius: WebGLUniformLocation | null
    frostMix: WebGLUniformLocation | null
    strong: WebGLUniformLocation | null
    tint: WebGLUniformLocation | null
    isCard: WebGLUniformLocation | null
  }
  displays: Map<string, CachedDisplayEntry>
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

function linkProgram(gl: WebGL2RenderingContext, vsSource: string, fsSource: string): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSource)
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource)
  const program = gl.createProgram()
  if (!vs || !fs || !program) return null

  gl.attachShader(program, vs)
  gl.attachShader(program, fs)
  gl.linkProgram(program)
  gl.deleteShader(vs)
  gl.deleteShader(fs)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('[liquid-glass] program link error:', gl.getProgramInfoLog(program))
    gl.deleteProgram(program)
    return null
  }
  return program
}

function createLinearTexture(gl: WebGL2RenderingContext): WebGLTexture | null {
  const texture = gl.createTexture()
  if (!texture) return null
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  return texture
}

function createFboTarget(gl: WebGL2RenderingContext, width: number, height: number): FboTarget | null {
  const texture = createLinearTexture(gl)
  const fbo = gl.createFramebuffer()
  if (!texture || !fbo) return null

  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  return { texture, fbo, width, height }
}

function ensureFboSize(gl: WebGL2RenderingContext, target: FboTarget, width: number, height: number): void {
  if (target.width === width && target.height === height) return
  gl.bindTexture(gl.TEXTURE_2D, target.texture)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
  target.width = width
  target.height = height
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

  const blurProgram = linkProgram(gl, FULLSCREEN_VERTEX_SHADER_SOURCE, BLUR_FRAGMENT_SHADER_SOURCE)
  const liquidProgram = linkProgram(gl, FULLSCREEN_VERTEX_SHADER_SOURCE, LIQUID_FRAGMENT_SHADER_SOURCE)
  if (!blurProgram || !liquidProgram) {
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
  // Bind attribute location 0 cleanly across both programs
  for (const prog of [blurProgram, liquidProgram]) {
    const loc = gl.getAttribLocation(prog, 'a_pos')
    if (loc >= 0) {
      gl.enableVertexAttribArray(loc)
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
    }
  }
  gl.bindVertexArray(null)

  sharedGl = {
    canvas,
    gl,
    vao,
    blurProgram,
    blurUniforms: {
      inputTex: gl.getUniformLocation(blurProgram, 'u_inputTex'),
      stepUV: gl.getUniformLocation(blurProgram, 'u_stepUV'),
      radius: gl.getUniformLocation(blurProgram, 'u_radius'),
      sigma: gl.getUniformLocation(blurProgram, 'u_sigma'),
    },
    liquidProgram,
    liquidUniforms: {
      rawBg: gl.getUniformLocation(liquidProgram, 'u_rawBg'),
      clearBlurBg: gl.getUniformLocation(liquidProgram, 'u_clearBlurBg'),
      regularBlurBg: gl.getUniformLocation(liquidProgram, 'u_regularBlurBg'),
      widgetSize: gl.getUniformLocation(liquidProgram, 'u_widgetSize'),
      widgetOffset: gl.getUniformLocation(liquidProgram, 'u_widgetOffset'),
      monitorSize: gl.getUniformLocation(liquidProgram, 'u_monitorSize'),
      dpr: gl.getUniformLocation(liquidProgram, 'u_dpr'),
      cornerRadius: gl.getUniformLocation(liquidProgram, 'u_cornerRadius'),
      frostMix: gl.getUniformLocation(liquidProgram, 'u_frostMix'),
      strong: gl.getUniformLocation(liquidProgram, 'u_strong'),
      tint: gl.getUniformLocation(liquidProgram, 'u_tint'),
      isCard: gl.getUniformLocation(liquidProgram, 'u_isCard'),
    },
    displays: new Map(),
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

function getSourceDimensions(source: TexImageSource): { width: number; height: number } {
  if (typeof HTMLImageElement !== 'undefined' && source instanceof HTMLImageElement) {
    return { width: source.naturalWidth || source.width, height: source.naturalHeight || source.height }
  }
  const sized = source as { width?: number; height?: number; videoWidth?: number; videoHeight?: number }
  return {
    width: sized.width ?? sized.videoWidth ?? 1280,
    height: sized.height ?? sized.videoHeight ?? 720,
  }
}

function runSeparableGaussianBlur(
  state: SharedGlState,
  sourceTex: WebGLTexture,
  tempTarget: FboTarget,
  destTarget: FboTarget,
  radius: number,
  sigma: number,
  stepScale = 1.0,
): void {
  const { gl, blurProgram, blurUniforms, vao } = state
  const w = destTarget.width
  const h = destTarget.height

  gl.useProgram(blurProgram)
  gl.bindVertexArray(vao)
  gl.uniform1i(blurUniforms.inputTex, 0)
  gl.uniform1i(blurUniforms.radius, radius)
  gl.uniform1f(blurUniforms.sigma, sigma)

  // Pass 1: Horizontal Gaussian blur -> tempTarget
  gl.bindFramebuffer(gl.FRAMEBUFFER, tempTarget.fbo)
  gl.viewport(0, 0, w, h)
  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, sourceTex)
  gl.uniform2f(blurUniforms.stepUV, stepScale / Math.max(1, w), 0)
  gl.drawArrays(gl.TRIANGLES, 0, 6)

  // Pass 2: Vertical Gaussian blur -> destTarget
  gl.bindFramebuffer(gl.FRAMEBUFFER, destTarget.fbo)
  gl.viewport(0, 0, w, h)
  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, tempTarget.texture)
  gl.uniform2f(blurUniforms.stepUV, 0, stepScale / Math.max(1, h))
  gl.drawArrays(gl.TRIANGLES, 0, 6)

  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
}

function ensureDisplayTextures(state: SharedGlState, frame: ProcessedWallpaperFrame): CachedDisplayEntry | null {
  const { gl, displays } = state
  const rawSource = frame.sourceData || frame.data
  let entry = displays.get(frame.displayKey)

  if (entry && entry.revision === frame.frameRevision && entry.sourceData === rawSource) {
    return entry
  }

  const uploadSource: TexImageSource | null =
    frame.sourceBitmap ?? getFallbackImage(frame.displayKey, rawSource)
  if (!uploadSource) {
    // Keep rendering the last uploaded GPU textures until the new source finishes loading — zero flicker!
    return entry ?? null
  }

  const dims = getSourceDimensions(uploadSource)
  const srcW = Math.max(16, dims.width)
  const srcH = Math.max(16, dims.height)
  const regW = Math.max(16, Math.round(srcW * 0.5))
  const regH = Math.max(16, Math.round(srcH * 0.5))

  if (!entry) {
    const rawTexture = createLinearTexture(gl)
    const clearTemp = createFboTarget(gl, srcW, srcH)
    const clearBlur = createFboTarget(gl, srcW, srcH)
    const regularTemp = createFboTarget(gl, regW, regH)
    const regularBlur = createFboTarget(gl, regW, regH)
    if (!rawTexture || !clearTemp || !clearBlur || !regularTemp || !regularBlur) return null
    entry = {
      rawTexture,
      clearTemp,
      clearBlur,
      regularTemp,
      regularBlur,
      revision: -1,
      sourceData: '',
      srcWidth: srcW,
      srcHeight: srcH,
    }
    displays.set(frame.displayKey, entry)
  } else {
    ensureFboSize(gl, entry.clearTemp, srcW, srcH)
    ensureFboSize(gl, entry.clearBlur, srcW, srcH)
    ensureFboSize(gl, entry.regularTemp, regW, regH)
    ensureFboSize(gl, entry.regularBlur, regW, regH)
    entry.srcWidth = srcW
    entry.srcHeight = srcH
  }

  gl.bindTexture(gl.TEXTURE_2D, entry.rawTexture)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, uploadSource)

  // Precompute Apple '.clear' FBO (silky ~2.4px optical water polish, 0kzh/glisse --lg-blur: 3px)
  runSeparableGaussianBlur(state, entry.rawTexture, entry.clearTemp, entry.clearBlur, 6, 2.1, 1.0)

  // Precompute Apple `.regular` FBO (true 2-pass ~16px separable Gaussian blur for dark-ink cards)
  runSeparableGaussianBlur(state, entry.rawTexture, entry.regularTemp, entry.regularBlur, 13, 5.6, 1.0)

  entry.revision = frame.frameRevision
  entry.sourceData = rawSource
  return entry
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
  ctx.filter = tint.isCard ? 'blur(14px) saturate(1.42)' : 'blur(1.5px) saturate(1.36)'
  ctx.drawImage(
    source,
    frame.bounds.x - widgetScreenX,
    frame.bounds.y - widgetScreenY,
    frame.bounds.width,
    frame.bounds.height,
  )
  ctx.filter = 'none'
  ctx.fillStyle = `rgba(${Math.round(tint.r * 255)}, ${Math.round(tint.g * 255)}, ${Math.round(tint.b * 255)}, ${tint.isCard ? 0.56 : 0.06})`
  ctx.fillRect(0, 0, width, height)
  ctx.restore()
  return true
}

/**
 * Synchronously renders Apple Liquid Glass into `targetCanvas` using the
 * multi-pass WebGL2 separable-Gaussian + Snell's-law squircle refraction +
 * CIE LCH perceptual glare pipeline, blitted atomically with `copy` (zero flicker).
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

  const displayEntry = ensureDisplayTextures(state, frame)
  if (!displayEntry) return false

  const dpr = Math.min(2, (typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1)
  const pixelW = Math.max(2, Math.round(width * dpr))
  const pixelH = Math.max(2, Math.round(height * dpr))

  if (state.canvas.width < pixelW || state.canvas.height < pixelH) {
    state.canvas.width = Math.max(state.canvas.width, Math.ceil(pixelW / 128) * 128)
    state.canvas.height = Math.max(state.canvas.height, Math.ceil(pixelH / 128) * 128)
  }

  const { gl, liquidProgram, liquidUniforms, vao } = state
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  gl.viewport(0, 0, pixelW, pixelH)
  gl.useProgram(liquidProgram)
  gl.bindVertexArray(vao)

  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, displayEntry.rawTexture)
  gl.uniform1i(liquidUniforms.rawBg, 0)

  gl.activeTexture(gl.TEXTURE1)
  gl.bindTexture(gl.TEXTURE_2D, displayEntry.clearBlur.texture)
  gl.uniform1i(liquidUniforms.clearBlurBg, 1)

  gl.activeTexture(gl.TEXTURE2)
  gl.bindTexture(gl.TEXTURE_2D, displayEntry.regularBlur.texture)
  gl.uniform1i(liquidUniforms.regularBlurBg, 2)

  gl.uniform2f(liquidUniforms.widgetSize, width, height)
  gl.uniform2f(liquidUniforms.widgetOffset, widgetScreenX - frame.bounds.x, widgetScreenY - frame.bounds.y)
  gl.uniform2f(liquidUniforms.monitorSize, frame.bounds.width, frame.bounds.height)
  gl.uniform1f(liquidUniforms.dpr, dpr)
  gl.uniform1f(liquidUniforms.cornerRadius, Math.max(4, cornerRadius))

  const tint = parseOverlayTint(overlayColor)
  // Default `.clear` widgets (Dock blur=16, Storage blur=15) stay 100% pure crystal-clear (`frostMix = 0`);
  // dragging blur slider above 18 smoothly adds frosted depth. `.regular` cards default to silky ~16px frost.
  const frostMix = tint.isCard
    ? Math.max(0.74, Math.min(1.0, (blurPx - 4) / 18))
    : Math.max(0.0, Math.min(0.76, (blurPx - 17) / 16))

  gl.uniform1f(liquidUniforms.frostMix, frostMix)
  gl.uniform1f(liquidUniforms.strong, strongRefraction ? 1.0 : 0.0)
  gl.uniform4f(liquidUniforms.tint, tint.r, tint.g, tint.b, tint.alpha)
  gl.uniform1f(liquidUniforms.isCard, tint.isCard ? 1.0 : 0.0)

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
