// GlassCountdown 增补：把设置页的六项玻璃参数接到 registry 引擎的实时绘制上。
// 只改 optics 数值，不改 shader 常量；所有组件仍走 liquid-glass 的 WebGL2 管线。

import type { GlassOptics } from './glass-layer'

export type GlassLayerKind = 'content' | 'control' | 'overlay'

export type GlassRuntimeParams = {
  /** false 时完全沿用 liquid-glass 默认值（设置尚未载入）。 */
  active: boolean
  /** 1.1–1.8，作为引擎 refraction 的倍率。 */
  refraction: number
  /** 8–44px，控件层目标 bevel 宽度；内容层按 12/26 缩放，浮层按 44/26 缩放。 */
  bevel: number
  /** 12–44px，映射为 bendDepth 倍率（kit 没有独立的物理厚度 uniform）。 */
  thickness: number
  /** 0.03–0.06，控件层中间放大倍率；内容层 ×0.75，浮层 ×1.5。 */
  magnify: number
  /** 0–1，边缘色散；内容层 ×0.55，浮层 ×1.2。 */
  dispersion: number
  /** 10–40px，控件层与内容层模糊；浮层 ×1.5。 */
  blurRadius: number
}

const DEFAULT_PARAMS: GlassRuntimeParams = {
  active: false,
  refraction: 1.5,
  bevel: 26,
  thickness: 26,
  magnify: 0.04,
  dispersion: 0.25,
  blurRadius: 16,
}

let current: GlassRuntimeParams = DEFAULT_PARAMS
const listeners = new Set<() => void>()

export function getGlassRuntime(): GlassRuntimeParams {
  return current
}

export function subscribeGlassRuntime(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** GlassProvider 每次载入或保存设置后调用；通知所有玻璃层立即重绘。 */
export function setGlassRuntime(next: Partial<GlassRuntimeParams>): void {
  current = { ...DEFAULT_PARAMS, ...current, ...next }
  for (const listener of listeners) listener()
}

/** 按第 7 节三层材质比例，把全局设置换算成某一层实际使用的参数。 */
export const GLASS_LAYER_FACTORS: Record<
  GlassLayerKind,
  { bevel: number; thickness: number; magnify: number; blur: number; refraction: number; dispersion: number }
> = {
  // 内容卡片：克制——bevel 12、thickness 12、magnify 0.03，折射倍率收 30%。
  content: { bevel: 12 / 26, thickness: 12 / 26, magnify: 0.75, blur: 1, refraction: 0.7, dispersion: 0.55 },
  // 控件按钮 / 导航：设置值就是这一层（默认 blur 16、bevel 26、thickness 26、magnify 0.04）。
  control: { bevel: 1, thickness: 1, magnify: 1, blur: 1, refraction: 1, dispersion: 1 },
  // 浮层对话框：blur 24、bevel 44、thickness 44、magnify 0.06。
  overlay: { bevel: 44 / 26, thickness: 44 / 26, magnify: 1.5, blur: 1.5, refraction: 1.2, dispersion: 1.2 },
}

export function runtimeBlurFor(layer: GlassLayerKind, blurRadius: number): number {
  return blurRadius * GLASS_LAYER_FACTORS[layer].blur
}

/**
 * 把全局参数叠加到组件自带 optics 上。
 * @param base 组件传入的 optics（例如 GlassCard 的 CARD_OPTICS）
 * @param layer 当前玻璃所在层级
 * @param runtime 全局设置
 * @param baseBevelPx 未叠加时该组件实际渲染的 bevel 宽度（px），用于把目标 px 换算成引擎倍率
 */
export function applyRuntimeOptics(
  base: GlassOptics | undefined,
  layer: GlassLayerKind,
  runtime: GlassRuntimeParams,
  baseBevelPx: number,
): GlassOptics {
  if (!runtime.active) return base ?? {}
  const f = GLASS_LAYER_FACTORS[layer]
  return {
    ...base,
    refraction: (base?.refraction ?? 1) * runtime.refraction * f.refraction,
    // 引擎只接受 bevel 倍率，这里按组件自身高度换算，使设置页的 26px 成为真实的目标 bevel 宽度。
    bevel: Math.max(0.05, (runtime.bevel * f.bevel) / Math.max(1, baseBevelPx)),
    // kit 没有单独的 thickness uniform：厚度以折射带深度（bendDepth）承载，数值越大边缘弯折带越深。
    bendDepth: Math.max(0.05, (base?.bendDepth ?? 1) * ((runtime.thickness * f.thickness) / 26)),
    magnify: runtime.magnify * f.magnify,
    dispersion: runtime.dispersion * f.dispersion,
  }
}
