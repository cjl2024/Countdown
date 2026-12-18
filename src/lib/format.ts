import type { ColorToken, EventCategory, RepeatRule } from '@/shared/types'

export const DAY_MS = 86_400_000

export const CATEGORY_LABELS: Record<EventCategory, string> = {
  life: '生活',
  work: '工作',
  anniversary: '纪念日',
  deadline: '截止日',
}

export const CATEGORY_ORDER: readonly EventCategory[] = ['life', 'work', 'anniversary', 'deadline']

export const REPEAT_LABELS: Record<RepeatRule, string> = {
  none: '不重复',
  yearly: '每年',
  monthly: '每月',
  weekly: '每周',
}

export const COLOR_LABELS: Record<ColorToken, string> = {
  accent: '主色',
  warm: '暖黄',
  success: '松石绿',
  danger: '珊瑚橙',
  neutral: '中性灰',
}

export function colorClass(token: ColorToken | string): string {
  switch (token) {
    case 'warm':
      return 'color-warm'
    case 'success':
      return 'color-success'
    case 'danger':
      return 'color-danger'
    case 'neutral':
      return 'color-neutral'
    default:
      return 'color-accent'
  }
}

/** 展示用：按浏览器本地时区格式化完整日期时间。 */
export function formatDateTime(iso: string): string {
  const date = new Date(iso)
  if (!Number.isFinite(date.getTime())) return '日期无效'
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date)
  } catch {
    return date.toLocaleString()
  }
}

export function formatShortDateTime(iso: string): string {
  const date = new Date(iso)
  if (!Number.isFinite(date.getTime())) return '日期无效'
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date)
  } catch {
    return date.toLocaleString()
  }
}

export function formatTime(iso: string): string {
  const date = new Date(iso)
  if (!Number.isFinite(date.getTime())) return ''
  try {
    return new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }).format(date)
  } catch {
    return date.toLocaleTimeString()
  }
}

export function formatMonthTitle(year: number, month: number): string {
  return `${year} 年 ${month} 月`
}

/** 本地日期 key：YYYY-MM-DD（用于日历分桶，避免 UTC 偏移把事件落到前一天）。 */
export function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function localDateKeyFromIso(iso: string): string {
  return localDateKey(new Date(iso))
}

export function formatDateForInput(date: Date): string {
  return localDateKey(date)
}

export function formatTimeForInput(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

/** 以本地时区构造 Date 并转 UTC ISO；非法日期返回 null。 */
export function localDateTimeToIso(dateText: string, timeText: string): string | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateText)
  const tm = /^(\d{2}):(\d{2})$/.exec(timeText || '00:00')
  if (!dm || !tm) return null
  const year = Number(dm[1])
  const month = Number(dm[2])
  const day = Number(dm[3])
  const hour = Number(tm[1])
  const minute = Number(tm[2])
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null
  const date = new Date(year, month - 1, day, hour, minute, 0, 0)
  // 校验日期没有被 JS 自动滚动（例如 2 月 30 日）。
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null
  return date.toISOString()
}

export function formatLeadMinutes(minutes: number): string {
  if (minutes === 1) return '1 分钟'
  if (minutes < 60) return `${minutes} 分钟`
  if (minutes % 1440 === 0) return `${minutes / 1440} 天`
  if (minutes % 60 === 0) return `${minutes / 60} 小时`
  return `${minutes} 分钟`
}

export const LEAD_QUICK_OPTIONS: readonly { minutes: number; label: string }[] = [
  { minutes: 5, label: '5 分钟' },
  { minutes: 15, label: '15 分钟' },
  { minutes: 60, label: '1 小时' },
  { minutes: 1440, label: '1 天' },
]

export function assertNever(value: never): never {
  throw new Error(`Unexpected value: ${String(value)}`)
}
