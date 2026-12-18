/**
 * GlassCountdown · 前后端共享类型（唯一数据契约）
 * 根命名空间：com.glasscountdown
 * 改动 CountdownEvent / GlassSettings 字段前必须先说明字段变更。
 */

export type CalendarType = 'solar' | 'lunar'
export type RepeatRule = 'none' | 'yearly' | 'monthly' | 'weekly'
export type EventCategory = 'life' | 'work' | 'anniversary' | 'deadline'
export type ColorToken = 'accent' | 'warm' | 'success' | 'danger' | 'neutral'
export type ThemeMode = 'light' | 'dark'

/** 倒数日事件。targetDate 永远存 UTC ISO 8601；本地时区只参与展示与重复滚动。 */
export interface CountdownEvent {
  /** crypto.randomUUID()，不可变主键 */
  id: string
  /** 必填，1–64 字符，去首尾空格 */
  title: string
  /** 必填，UTC ISO 8601，晚于创建时当前时间 */
  targetDate: string
  /** 日期解释类型，默认 solar */
  calendarType: CalendarType
  /** 仅 lunar 时存原始农历串，如 "2026-08-15" */
  lunarDate: string | null
  /** 重复规则，默认 none */
  repeatRule: RepeatRule
  /** 是否置顶，默认 false */
  pinned: boolean
  /** 分类，默认 life */
  category: EventCategory
  /** 从 5 个语义 token 中选择，默认 accent */
  colorToken: ColorToken
  /** 备注，0–200 字符 */
  notes: string
  /** 是否开启提醒，默认 false */
  reminderEnabled: boolean
  /** 提前提醒分钟数，1–10080，默认 60 */
  reminderLeadMinutes: number
  /** UTC ISO 时间，服务端写入，用于防重 */
  remindedAt: string | null
  /** 创建时间，UTC ISO，不可变 */
  createdAt: string
}

/** 玻璃光学参数与全局偏好，通过 /api/settings 读写。 */
export interface GlassSettings {
  /** 迁移用，当前为 1 */
  schemaVersion: number
  /** 折射率 1.1–1.8 */
  refraction: number
  /** bevel 宽度 8–44 px */
  bevel: number
  /** 厚度 12–44 px */
  thickness: number
  /** 中间放大 0.03–0.06 */
  magnify: number
  /** 色散 0–1 */
  dispersion: number
  /** 模糊半径 10–40 px */
  blurRadius: number
  /** 深浅色；首次进入时可先取系统偏好 */
  theme: ThemeMode
  /** 覆盖系统的减弱动效开关 */
  reduceMotion: boolean
  /** 触觉反馈开关 */
  hapticEnabled: boolean
}

/** 提醒通知载荷（不落库；remindedAt 仍由服务端事件记录维护）。 */
export interface Reminder {
  eventId: string
  title: string
  targetDate: string
  kind: 'lead' | 'expired' | 'rolled'
  message: string
  createdAt: string
}

export type ReminderKind = Reminder['kind']

export const EVENT_CATEGORIES: readonly EventCategory[] = ['life', 'work', 'anniversary', 'deadline']
export const COLOR_TOKENS: readonly ColorToken[] = ['accent', 'warm', 'success', 'danger', 'neutral']
export const REPEAT_RULES: readonly RepeatRule[] = ['none', 'yearly', 'monthly', 'weekly']
export const CALENDAR_TYPES: readonly CalendarType[] = ['solar', 'lunar']

export const EVENT_LIMITS = {
  titleMin: 1,
  titleMax: 64,
  notesMax: 200,
  leadMin: 1,
  leadMax: 10080,
} as const

/** 设置页六项玻璃参数的范围与步长；第 7 节的三层材质比例在玻璃运行时中换算。 */
export const GLASS_SETTING_LIMITS = {
  refraction: { min: 1.1, max: 1.8, step: 0.01 },
  bevel: { min: 8, max: 44, step: 1 },
  thickness: { min: 12, max: 44, step: 1 },
  magnify: { min: 0.03, max: 0.06, step: 0.001 },
  dispersion: { min: 0, max: 1, step: 0.01 },
  blurRadius: { min: 10, max: 40, step: 1 },
} as const

export type GlassSettingKey = keyof typeof GLASS_SETTING_LIMITS

export const DEFAULT_GLASS_SETTINGS: GlassSettings = {
  schemaVersion: 1,
  refraction: 1.5,
  bevel: 26,
  thickness: 26,
  magnify: 0.04,
  dispersion: 0.25,
  blurRadius: 16,
  theme: 'light',
  reduceMotion: false,
  hapticEnabled: true,
}

export function clampGlassSetting(key: GlassSettingKey, value: number): number {
  const { min, max } = GLASS_SETTING_LIMITS[key]
  const stepped = Math.round((Math.min(max, Math.max(min, value)) - min) / GLASS_SETTING_LIMITS[key].step) * GLASS_SETTING_LIMITS[key].step + min
  return Number(Math.min(max, Math.max(min, stepped)).toFixed(4))
}

/* ------------------------------ API 契约 ------------------------------ */

export type EventInput = Omit<CountdownEvent, 'id' | 'remindedAt' | 'createdAt'>

export interface ImportEventInput extends Partial<Omit<CountdownEvent, 'title' | 'targetDate'>> {
  title: string
  targetDate: string
}

/** 覆盖六项之外的所有可编辑设置字段。 */
export type SettingsPatch = Partial<GlassSettings>

export interface EventsResponse {
  events: CountdownEvent[]
}

export interface EventResponse {
  event: CountdownEvent
}

export interface SettingsResponse {
  settings: GlassSettings
}

export interface RemindResponse {
  claimed: boolean
  event: CountdownEvent | null
}

export interface ExpireResponse {
  action: 'rolled' | 'marked' | 'noop'
  event: CountdownEvent | null
  previousTargetDate?: string
}

export interface ImportResponse {
  imported: number
  skipped: number
  events: CountdownEvent[]
}

export interface ExportResponse {
  app: 'com.glasscountdown'
  schemaVersion: 1
  exportedAt: string
  events: CountdownEvent[]
}

export interface ApiErrorBody {
  error: string
  fields?: Record<string, string>
}
