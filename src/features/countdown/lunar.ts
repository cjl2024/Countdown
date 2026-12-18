import { Lunar, LunarMonth, Solar } from 'lunar-javascript'

export type LunarParts = { year: number; month: number; day: number }

const LUNAR_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/

export function parseLunarDate(value: string | null | undefined): LunarParts | null {
  if (!value) return null
  const match = LUNAR_RE.exec(value.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (!isValidLunarDate(year, month, day)) return null
  return { year, month, day }
}

/** 从浏览器本地日期取得农历年月日（用于新建农历事件时初始化）。 */
export function lunarPartsFromDate(date: Date): LunarParts {
  const lunar = Solar.fromYmd(date.getFullYear(), date.getMonth() + 1, date.getDate()).getLunar()
  return { year: lunar.getYear(), month: Math.abs(lunar.getMonth()), day: lunar.getDay() }
}

export function lunarDayCount(year: number, month: number): number {
  try {
    return LunarMonth.fromYm(year, month).getDayCount()
  } catch {
    return 30
  }
}

export function isValidLunarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1) return false
  return day <= lunarDayCount(year, month)
}

/** 农历 → 公历（只返回年月日，时分由调用方按本地时区拼接）。 */
export function lunarToSolarParts(year: number, month: number, day: number): { year: number; month: number; day: number } | null {
  if (!isValidLunarDate(year, month, day)) return null
  try {
    const solar = Lunar.fromYmdHms(year, month, day, 12, 0, 0).getSolar()
    return { year: solar.getYear(), month: solar.getMonth(), day: solar.getDay() }
  } catch {
    return null
  }
}

/** 公历 → 农历原始串 "YYYY-MM-DD"；保持与 shared 的 lunarDate 格式一致。 */
export function solarPartsToLunarString(year: number, month: number, day: number): string {
  const lunar = Solar.fromYmd(year, month, day).getLunar()
  return `${String(lunar.getYear()).padStart(4, '0')}-${String(Math.abs(lunar.getMonth())).padStart(2, '0')}-${String(lunar.getDay()).padStart(2, '0')}`
}

/** 农历 (y,m,d) + 本地时间 → UTC ISO；无效日期或时间返回 null。 */
export function lunarToIsoDateTime(lunarDate: LunarParts, timeText: string): string | null {
  const solar = lunarToSolarParts(lunarDate.year, lunarDate.month, lunarDate.day)
  if (!solar) return null
  const tm = /^(\d{2}):(\d{2})$/.exec(timeText || '00:00')
  if (!tm) return null
  const hour = Number(tm[1])
  const minute = Number(tm[2])
  if (hour > 23 || minute > 59) return null
  const local = new Date(solar.year, solar.month - 1, solar.day, hour, minute, 0, 0)
  if (local.getFullYear() !== solar.year || local.getMonth() !== solar.month - 1 || local.getDate() !== solar.day) return null
  return local.toISOString()
}
