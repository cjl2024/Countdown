import {
  DEFAULT_GLASS_SETTINGS,
  GLASS_SETTING_LIMITS,
  clampGlassSetting,
  type GlassSettingKey,
  type GlassSettings,
  type SettingsPatch,
} from '@/shared/types'

export { DEFAULT_GLASS_SETTINGS, GLASS_SETTING_LIMITS, clampGlassSetting }
export type { GlassSettingKey, GlassSettings, SettingsPatch }

export type GlassSliderMeta = {
  key: GlassSettingKey
  label: string
  description: string
  unit: string
  min: number
  max: number
  step: number
  /** 显示小数位数。 */
  digits: number
}

/** 设置页「玻璃材质」六个滑块的顺序、范围与说明；数值范围直接来自共享契约。 */
export const GLASS_SLIDERS: readonly GlassSliderMeta[] = [
  {
    key: 'refraction',
    label: '折射率',
    description: '边缘弯折背景的强度倍率。',
    unit: '',
    ...GLASS_SETTING_LIMITS.refraction,
    digits: 2,
  },
  {
    key: 'bevel',
    label: 'Bevel 宽度',
    description: '玻璃边缘斜面的宽度，控件层默认 26px。',
    unit: 'px',
    ...GLASS_SETTING_LIMITS.bevel,
    digits: 0,
  },
  {
    key: 'thickness',
    label: '厚度',
    description: '映射为折射带深度；数值越大，边缘受力带越深。',
    unit: 'px',
    ...GLASS_SETTING_LIMITS.thickness,
    digits: 0,
  },
  {
    key: 'magnify',
    label: '中间放大',
    description: '玻璃中央对背景的放大倍率。',
    unit: '',
    ...GLASS_SETTING_LIMITS.magnify,
    digits: 3,
  },
  {
    key: 'dispersion',
    label: '色散',
    description: '边缘色散（RGB 分离）强度。',
    unit: '',
    ...GLASS_SETTING_LIMITS.dispersion,
    digits: 2,
  },
  {
    key: 'blurRadius',
    label: '模糊半径',
    description: '玻璃面的模糊程度；浮层按 1.5 倍换算。',
    unit: 'px',
    ...GLASS_SETTING_LIMITS.blurRadius,
    digits: 0,
  },
]

export const GLASS_SLIDER_BY_KEY = Object.fromEntries(GLASS_SLIDERS.map((s) => [s.key, s])) as Record<GlassSettingKey, GlassSliderMeta>

/** 只重置六项光学参数，保留主题、减弱动效与触觉开关。 */
export function pickGlassDefaults(settings: GlassSettings): Pick<GlassSettings, GlassSettingKey> {
  return {
    refraction: DEFAULT_GLASS_SETTINGS.refraction,
    bevel: DEFAULT_GLASS_SETTINGS.bevel,
    thickness: DEFAULT_GLASS_SETTINGS.thickness,
    magnify: DEFAULT_GLASS_SETTINGS.magnify,
    dispersion: DEFAULT_GLASS_SETTINGS.dispersion,
    blurRadius: DEFAULT_GLASS_SETTINGS.blurRadius,
  }
}
