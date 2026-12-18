import { Lunar, LunarMonth, Solar } from 'lunar-javascript'
import type { CountdownEvent, RepeatRule } from '../shared/types.js'

/**
 * 服务端时间工具：所有重复滚动都按客户端传入的 IANA 时区（如 Asia/Shanghai）计算，
 * 而不是服务器进程的时区。客户端通过 X-Time-Zone 请求头传值；不合法时回退 UTC。
 */

type ZonedParts = { year: number; month: number; day: number; hour: number; minute: number; second: number }

export function normalizeTimeZone(input: unknown): string {
  if (typeof input !== 'string' || !input.trim()) return 'UTC'
  const candidate = input.trim()
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format()
    return candidate
  } catch {
    return 'UTC'
  }
}

export function getZonedParts(date: Date, timeZone: string): ZonedParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
  const parts: Record<string, number> = {}
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value)
  }
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour === 24 ? 0 : parts.hour,
    minute: parts.minute,
    second: parts.second,
  }
}

/** 某一 UTC 瞬间，在目标时区相对 UTC 的偏移（毫秒，东区为正）。 */
function offsetAt(instantMs: number, timeZone: string): number {
  const p = getZonedParts(new Date(instantMs), timeZone)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return asUtc - instantMs
}

/** 把目标时区的本地日期时间换算为 UTC 瞬间；对夏令时边界做两次偏移校正。 */
export function zonedDateTimeToUtc(parts: ZonedParts, timeZone: string): Date {
  const naive = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second)
  const first = naive - offsetAt(naive, timeZone)
  const second = naive - offsetAt(first, timeZone)
  return new Date(second)
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/**
 * 从锚点日期推进 steps 个周期。始终以最初的锚点日号为基准再收敛到目标月末，
 * 避免 1 月 31 日 → 2 月 28 日 → 3 月 28 日（应回到 3 月 31 日）的日号丢失。
 */
function shiftSolar(parts: ZonedParts, rule: Exclude<RepeatRule, 'none'>, steps = 1): ZonedParts {
  if (rule === 'weekly') {
    const d = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + 7 * steps))
    return { ...parts, year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() }
  }
  if (rule === 'monthly') {
    const total = parts.year * 12 + (parts.month - 1) + steps
    const year = Math.floor(total / 12)
    const month = (total % 12) + 1
    return { ...parts, year, month, day: Math.min(parts.day, daysInMonth(year, month)) }
  }
  const year = parts.year + steps
  return { ...parts, year, day: Math.min(parts.day, daysInMonth(year, parts.month)) }
}

function parseLunarDate(value: string | null): { year: number; month: number; day: number } | null {
  if (!value) return null
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 30) return null
  return { year, month, day }
}

function lunarDayCount(year: number, month: number): number {
  try {
    return LunarMonth.fromYm(year, month).getDayCount()
  } catch {
    return 30
  }
}

export function lunarToSolarDate(year: number, month: number, day: number): { year: number; month: number; day: number } {
  const solar = Lunar.fromYmd(year, month, day).getSolar()
  return { year: solar.getYear(), month: solar.getMonth(), day: solar.getDay() }
}

/** 公历日期 → 农历串 "YYYY-MM-DD"（用于农历每周滚动后同步 lunarDate）。 */
export function solarToLunarDate(year: number, month: number, day: number): string {
  const lunar = Solar.fromYmd(year, month, day).getLunar()
  const m = Math.abs(lunar.getMonth())
  return `${String(lunar.getYear()).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(lunar.getDay()).padStart(2, '0')}`
}

/** 农历日期合法性（例：八月只有 29 天时，三十不存在）。 */
export function isValidLunarDate(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1) return false
  return day <= lunarDayCount(year, month)
}

type RollResult = { event: CountdownEvent; rolled: boolean }

/**
 * 若事件已到期且 repeatRule != none，则滚动到下一个未来周期，并重置 remindedAt。
 * - 公历：按用户时区的本地日历加年 / 月 / 周，保留本地时分秒；
 * - 农历：按农历年 / 月推进（日号超出该月天数时收敛到月末），再换算为公历并写回 targetDate；
 *   农历每周按公历 7 天推进，同时同步新的 lunarDate。
 * 事务与 remindedAt 的写回由调用方（routes/events.ts）负责。
 */
export function rollEventIfDue(event: CountdownEvent, now: Date, timeZone: string): RollResult {
  if (event.repeatRule === 'none') return { event, rolled: false }
  const currentMs = Date.parse(event.targetDate)
  if (!Number.isFinite(currentMs) || currentMs > now.getTime()) return { event, rolled: false }

  const rule = event.repeatRule
  const oldParts = getZonedParts(new Date(currentMs), timeZone)
  const lunar = event.calendarType === 'lunar' ? parseLunarDate(event.lunarDate) : null

  let nextMs = currentMs
  let nextLunarDate = event.lunarDate
  let guard = 0
  let step = 0

  if (lunar && event.calendarType === 'lunar') {
    const anchor = lunar
    while (nextMs <= now.getTime() && guard < 600) {
      guard += 1
      step += 1
      if (rule === 'weekly') {
        // 农历每周：以原目标为锚点按公历 7 天推进，同时同步新的 lunarDate。
        const shifted = shiftSolar(oldParts, 'weekly', step)
        nextMs = zonedDateTimeToUtc(shifted, timeZone).getTime()
        nextLunarDate = solarToLunarDate(shifted.year, shifted.month, shifted.day)
      } else if (rule === 'yearly') {
        const year = anchor.year + step
        const month = anchor.month
        const day = Math.min(anchor.day, lunarDayCount(year, month))
        const solar = lunarToSolarDate(year, month, day)
        nextMs = zonedDateTimeToUtc({ ...solar, hour: oldParts.hour, minute: oldParts.minute, second: oldParts.second }, timeZone).getTime()
        nextLunarDate = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      } else {
        const total = anchor.year * 12 + (anchor.month - 1) + step
        const year = Math.floor(total / 12)
        const month = (total % 12) + 1
        const day = Math.min(anchor.day, lunarDayCount(year, month))
        const solar = lunarToSolarDate(year, month, day)
        nextMs = zonedDateTimeToUtc({ ...solar, hour: oldParts.hour, minute: oldParts.minute, second: oldParts.second }, timeZone).getTime()
        nextLunarDate = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      }
    }
  } else {
    while (nextMs <= now.getTime() && guard < 600) {
      guard += 1
      step += 1
      // 以原目标为锚点推进，保留本地时分秒与锚点日号（月末自动收敛）。
      const shifted = shiftSolar(oldParts, rule, step)
      nextMs = zonedDateTimeToUtc(shifted, timeZone).getTime()
      if (event.calendarType === 'lunar') nextLunarDate = solarToLunarDate(shifted.year, shifted.month, shifted.day)
    }
  }

  if (!Number.isFinite(nextMs) || nextMs <= now.getTime() || guard >= 600) {
    return { event, rolled: false }
  }

  return {
    rolled: true,
    event: {
      ...event,
      targetDate: new Date(nextMs).toISOString(),
      lunarDate: event.calendarType === 'lunar' ? nextLunarDate : null,
      remindedAt: null,
    },
  }
}
