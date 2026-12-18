import {
  CALENDAR_TYPES,
  COLOR_TOKENS,
  DEFAULT_GLASS_SETTINGS,
  EVENT_CATEGORIES,
  EVENT_LIMITS,
  GLASS_SETTING_LIMITS,
  REPEAT_RULES,
  clampGlassSetting,
  type CalendarType,
  type ColorToken,
  type EventCategory,
  type EventInput,
  type GlassSettingKey,
  type GlassSettings,
  type RepeatRule,
} from '../shared/types.js'
import { isValidLunarDate } from './time.js'

export type FieldErrors = Record<string, string>

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; fields: FieldErrors }

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

const LUNAR_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/

export function validateLunarString(value: unknown): { ok: true; value: string } | { ok: false; message: string } {
  if (typeof value !== 'string') return { ok: false, message: '农历日期格式应为 YYYY-MM-DD' }
  const match = LUNAR_RE.exec(value.trim())
  if (!match) return { ok: false, message: '农历日期格式应为 YYYY-MM-DD' }
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (!isValidLunarDate(year, month, day)) return { ok: false, message: '该农历日期不存在，请检查月份与日号' }
  return {
    ok: true,
    value: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
  }
}

/**
 * 校验并规范化 CountdownEvent 的可编辑字段。
 * @param input 请求体（未知 JSON）
 * @param options.mustBeFuture 创建/编辑时必须晚于当前时间；导入历史 JSON 时允许过去日期
 */
export function validateEventInput(
  input: unknown,
  options: { mustBeFuture?: boolean } = {},
): ValidationResult<EventInput> {
  const fields: FieldErrors = {}
  if (!isRecord(input)) return { ok: false, fields: { body: '请求体必须是 JSON 对象' } }

  const titleRaw = typeof input.title === 'string' ? input.title.trim() : ''
  if (titleRaw.length < EVENT_LIMITS.titleMin || titleRaw.length > EVENT_LIMITS.titleMax) {
    fields.title = `标题需为 ${EVENT_LIMITS.titleMin}–${EVENT_LIMITS.titleMax} 个字符`
  }

  let targetIso = ''
  if (typeof input.targetDate !== 'string' || !input.targetDate.trim()) {
    fields.targetDate = '请选择目标日期时间'
  } else {
    const ms = Date.parse(input.targetDate)
    if (!Number.isFinite(ms)) fields.targetDate = '目标日期时间无效'
    else if (options.mustBeFuture !== false && ms <= Date.now()) fields.targetDate = '目标时间必须晚于当前时间'
    else targetIso = new Date(ms).toISOString()
  }

  const calendarType = CALENDAR_TYPES.includes(input.calendarType as CalendarType)
    ? (input.calendarType as CalendarType)
    : 'solar'
  if (input.calendarType !== undefined && !CALENDAR_TYPES.includes(input.calendarType as CalendarType)) {
    fields.calendarType = '日期类型只能是 solar 或 lunar'
  }

  let lunarDate: string | null = null
  if (calendarType === 'lunar') {
    const check = validateLunarString(input.lunarDate)
    if (!check.ok) fields.lunarDate = check.message
    else lunarDate = check.value
  } else if (input.lunarDate !== null && input.lunarDate !== undefined && input.lunarDate !== '') {
    // 公历事件不允许夹带农历串，避免后续滚动读错数据。
    fields.lunarDate = '公历事件的 lunarDate 必须为空'
  }

  const repeatRule = REPEAT_RULES.includes(input.repeatRule as RepeatRule)
    ? (input.repeatRule as RepeatRule)
    : 'none'
  if (input.repeatRule !== undefined && !REPEAT_RULES.includes(input.repeatRule as RepeatRule)) {
    fields.repeatRule = '重复规则无效'
  }

  const category = EVENT_CATEGORIES.includes(input.category as EventCategory)
    ? (input.category as EventCategory)
    : 'life'
  if (input.category !== undefined && !EVENT_CATEGORIES.includes(input.category as EventCategory)) {
    fields.category = '分类无效'
  }

  const colorToken = COLOR_TOKENS.includes(input.colorToken as ColorToken)
    ? (input.colorToken as ColorToken)
    : 'accent'
  if (input.colorToken !== undefined && !COLOR_TOKENS.includes(input.colorToken as ColorToken)) {
    fields.colorToken = '颜色 token 无效'
  }

  const notes = typeof input.notes === 'string' ? input.notes.slice(0, EVENT_LIMITS.notesMax + 1) : ''
  if (notes.length > EVENT_LIMITS.notesMax) fields.notes = `备注最多 ${EVENT_LIMITS.notesMax} 个字符`

  const reminderEnabled = input.reminderEnabled === true
  if (input.reminderEnabled !== undefined && typeof input.reminderEnabled !== 'boolean') {
    fields.reminderEnabled = '提醒开关必须是布尔值'
  }

  let reminderLeadMinutes = 60
  if (input.reminderLeadMinutes !== undefined) {
    const n = Number(input.reminderLeadMinutes)
    if (!Number.isInteger(n) || n < EVENT_LIMITS.leadMin || n > EVENT_LIMITS.leadMax) {
      fields.reminderLeadMinutes = `提前量需为 ${EVENT_LIMITS.leadMin}–${EVENT_LIMITS.leadMax} 的整数分钟`
    } else reminderLeadMinutes = n
  }

  const pinned = input.pinned === true
  if (input.pinned !== undefined && typeof input.pinned !== 'boolean') fields.pinned = '置顶必须是布尔值'

  if (Object.keys(fields).length > 0) return { ok: false, fields }

  return {
    ok: true,
    value: {
      title: titleRaw,
      targetDate: targetIso,
      calendarType,
      lunarDate,
      repeatRule,
      pinned,
      category,
      colorToken,
      notes,
      reminderEnabled,
      reminderLeadMinutes,
    },
  }
}

/** 校验并规范化设置写入；数值超出范围时收敛到边界（滑块本身也不会越界）。 */
export function validateSettingsPatch(input: unknown): ValidationResult<Partial<GlassSettings>> {
  if (!isRecord(input)) return { ok: false, fields: { body: '请求体必须是 JSON 对象' } }
  const fields: FieldErrors = {}
  const patch: Partial<GlassSettings> = {}

  for (const key of Object.keys(GLASS_SETTING_LIMITS) as GlassSettingKey[]) {
    if (input[key] === undefined) continue
    const n = Number(input[key])
    if (!Number.isFinite(n)) {
      fields[key] = '必须是数字'
      continue
    }
    const clamped = clampGlassSetting(key, n)
    if (Math.abs(clamped - n) > 1e-9) fields[key] = '超出允许范围'
    else patch[key] = clamped
  }

  if (input.theme !== undefined) {
    if (input.theme === 'light' || input.theme === 'dark') patch.theme = input.theme
    else fields.theme = '主题只能是 light 或 dark'
  }
  if (input.reduceMotion !== undefined) {
    if (typeof input.reduceMotion === 'boolean') patch.reduceMotion = input.reduceMotion
    else fields.reduceMotion = '必须是布尔值'
  }
  if (input.hapticEnabled !== undefined) {
    if (typeof input.hapticEnabled === 'boolean') patch.hapticEnabled = input.hapticEnabled
    else fields.hapticEnabled = '必须是布尔值'
  }

  if (Object.keys(fields).length > 0) return { ok: false, fields }
  return { ok: true, value: { ...patch, schemaVersion: 1 } }
}

export function applySettingsPatch(current: GlassSettings, patch: Partial<GlassSettings>): GlassSettings {
  return {
    ...DEFAULT_GLASS_SETTINGS,
    ...current,
    ...patch,
    schemaVersion: 1,
    theme: patch.theme ?? current.theme,
    reduceMotion: patch.reduceMotion ?? current.reduceMotion,
    hapticEnabled: patch.hapticEnabled ?? current.hapticEnabled,
  }
}
