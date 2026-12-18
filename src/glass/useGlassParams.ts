import { createContext, useContext } from 'react'
import type { GlassSettingKey, GlassSettings, SettingsPatch } from '@/shared/types'
import { setGlassRuntime } from '@/components/liquid-glass/glass-runtime'

export type GlassContextValue = {
  settings: GlassSettings
  /** 设置是否已从加载中恢复（false 时页面显示骨架）。 */
  loading: boolean
  /** 正在等待后端保存。 */
  saving: boolean
  /** 后端是否可达；false 时设置与事件降级为本地缓存。 */
  offline: boolean
  /** localStorage 是否受限（内存模式）。 */
  memoryOnly: boolean
  error: string | null
  updateSettings: (patch: SettingsPatch) => void
  updateGlassSetting: (key: GlassSettingKey, value: number) => void
  resetGlass: () => void
  reloadSettings: () => Promise<void>
}

export const GlassContext = createContext<GlassContextValue | null>(null)

/** 读取全局玻璃设置；必须在 <GlassProvider> 内使用。 */
export function useGlassParams(): GlassContextValue {
  const value = useContext(GlassContext)
  if (!value) throw new Error('useGlassParams must be used inside <GlassProvider>')
  return value
}

/**
 * 把 GlassSettings 同步到 documentElement：
 * - 六个 CSS 变量：--glass-refraction / --glass-bevel / --glass-thickness /
 *   --glass-magnify / --glass-dispersion / --glass-blur
 * - data-theme（light / dark）与 data-reduce-motion
 * - 同时写入 liquid-glass 的运行时桥，驱动 WebGL 引擎立即重绘（不刷新页面）。
 */
export function applyGlassDocument(settings: GlassSettings): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.dataset.theme = settings.theme
  // liquid-glass 组件内部使用 Tailwind 的 dark: 变体；它跟随 .dark 类而非 data-theme。
  root.classList.toggle('dark', settings.theme === 'dark')
  root.dataset.reduceMotion = settings.reduceMotion ? 'true' : 'false'
  root.style.colorScheme = settings.theme
  root.style.setProperty('--glass-refraction', String(settings.refraction))
  root.style.setProperty('--glass-bevel', `${settings.bevel}px`)
  root.style.setProperty('--glass-thickness', `${settings.thickness}px`)
  root.style.setProperty('--glass-magnify', String(settings.magnify))
  root.style.setProperty('--glass-dispersion', String(settings.dispersion))
  root.style.setProperty('--glass-blur', `${settings.blurRadius}px`)
  setGlassRuntime({
    active: true,
    refraction: settings.refraction,
    bevel: settings.bevel,
    thickness: settings.thickness,
    magnify: settings.magnify,
    dispersion: settings.dispersion,
    blurRadius: settings.blurRadius,
  })
}
