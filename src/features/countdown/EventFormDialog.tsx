import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { GlassDialog, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from '@/components/liquid-glass/glass-dialog'
import { HapticButton } from '@/components/HapticButton'
import { COLOR_LABELS, CATEGORY_LABELS, CATEGORY_ORDER, LEAD_QUICK_OPTIONS, REPEAT_LABELS, colorClass, formatDateForInput, formatLeadMinutes, formatTimeForInput, localDateTimeToIso } from '@/lib/format'
import {
  isValidLunarDate,
  lunarDayCount,
  lunarPartsFromDate,
  lunarToIsoDateTime,
  lunarToSolarParts,
  parseLunarDate,
} from '@/features/countdown/lunar'
import { CALENDAR_TYPES, COLOR_TOKENS, EVENT_LIMITS, REPEAT_RULES, type CalendarType, type ColorToken, type CountdownEvent, type EventCategory, type EventInput, type RepeatRule } from '@/shared/types'

export type EventFormResult = { ok: boolean; error?: string; fields?: Record<string, string> }

export type EventFormDialogProps = {
  open: boolean
  /** null = 新建；否则为编辑对象。 */
  event: CountdownEvent | null
  /** 新建时可选：从日历选中的本地日期（YYYY-MM-DD）。 */
  initialDate?: string
  onClose: () => void
  onSubmit: (input: EventInput, id: string | null) => Promise<EventFormResult>
}

function defaultStart(): Date {
  const date = new Date(Date.now() + 60 * 60 * 1000)
  date.setSeconds(0, 0)
  date.setMinutes(Math.ceil(date.getMinutes() / 5) * 5)
  return date
}

const LUNAR_MONTH_NAMES = ['正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '冬月', '腊月']

/**
 * EventFormDialog —— 新建 / 编辑倒数日的 GlassDialog 表单。
 * 对话框本身是浮层玻璃；内部只使用普通输入控件与 GlassButton（最多两层玻璃），不再嵌 GlassCard。
 * 农历模式下：先以 lunar-javascript 把所选农历日期换算为公历，再按浏览器本地时区拼出 UTC ISO 写入 targetDate，
 * 同时保留 calendarType='lunar' 与 lunarDate="YYYY-MM-DD"。
 */
export function EventFormDialog({ open, event, initialDate, onClose, onSubmit }: EventFormDialogProps) {
  const [title, setTitle] = useState('')
  const [dateText, setDateText] = useState('')
  const [timeText, setTimeText] = useState('09:00')
  const [calendarType, setCalendarType] = useState<CalendarType>('solar')
  const [lunarYear, setLunarYear] = useState(2026)
  const [lunarMonth, setLunarMonth] = useState(1)
  const [lunarDay, setLunarDay] = useState(1)
  const [repeatRule, setRepeatRule] = useState<RepeatRule>('none')
  const [pinned, setPinned] = useState(false)
  const [category, setCategory] = useState<EventCategory>('life')
  const [colorToken, setColorToken] = useState<ColorToken>('accent')
  const [notes, setNotes] = useState('')
  const [reminderEnabled, setReminderEnabled] = useState(false)
  const [leadMinutes, setLeadMinutes] = useState(60)
  const [customLead, setCustomLead] = useState('60')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  // 打开或切换编辑对象时重置表单。
  useEffect(() => {
    if (!open) return
    setErrors({})
    setFormError(null)
    setPending(false)
    if (event) {
      const target = new Date(event.targetDate)
      const valid = Number.isFinite(target.getTime())
      const date = valid ? target : defaultStart()
      setTitle(event.title)
      setDateText(formatDateForInput(date))
      setTimeText(formatTimeForInput(date))
      setCalendarType(event.calendarType)
      const lunarParts = (event.calendarType === 'lunar' ? parseLunarDate(event.lunarDate) : null) ?? lunarPartsFromDate(date)
      setLunarYear(lunarParts.year)
      setLunarMonth(lunarParts.month)
      setLunarDay(lunarParts.day)
      setRepeatRule(event.repeatRule)
      setPinned(event.pinned)
      setCategory(event.category)
      setColorToken(event.colorToken)
      setNotes(event.notes)
      setReminderEnabled(event.reminderEnabled)
      setLeadMinutes(event.reminderLeadMinutes)
      setCustomLead(String(event.reminderLeadMinutes))
    } else {
      const now = new Date()
      const plusHour = defaultStart()
      let date = plusHour
      let timeSource = plusHour
      if (initialDate) {
        // 从日历选中某天：默认上午 9 点；若选的是今天，则用当前之后 1 小时（跨日时压到 23:59）。
        const parsed = /^(\d{4})-(\d{2})-(\d{2})$/.exec(initialDate)
        if (parsed) {
          date = new Date(Number(parsed[1]), Number(parsed[2]) - 1, Number(parsed[3]), 9, 0, 0, 0)
          if (formatDateForInput(date) === formatDateForInput(now)) {
            timeSource = formatDateForInput(plusHour) === formatDateForInput(now)
              ? plusHour
              : new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 0, 0)
          }
        }
      }
      setTitle('')
      setDateText(formatDateForInput(date))
      setTimeText(formatTimeForInput(timeSource))
      setCalendarType('solar')
      const lunarParts = lunarPartsFromDate(date)
      setLunarYear(lunarParts.year)
      setLunarMonth(lunarParts.month)
      setLunarDay(lunarParts.day)
      setRepeatRule('none')
      setPinned(false)
      setCategory('life')
      setColorToken('accent')
      setNotes('')
      setReminderEnabled(false)
      setLeadMinutes(60)
      setCustomLead('60')
    }
  }, [open, event, initialDate])

  // 弹窗打开时锁定背景滚动由 GlassDialog 负责；这里只处理 Esc 在保存中不关闭。
  const requestClose = () => {
    if (pending) return
    onClose()
  }

  const maxLunarDay = useMemo(() => lunarDayCount(lunarYear, lunarMonth), [lunarYear, lunarMonth])
  const lunarYearOptions = useMemo(() => {
    const years: number[] = []
    for (let year = 1900; year <= 2100; year += 1) years.push(year)
    return years
  }, [])

  const changeLunar = (year: number, month: number, day: number) => {
    const safeDay = Math.min(day, lunarDayCount(year, month))
    setLunarYear(year)
    setLunarMonth(month)
    setLunarDay(Math.max(1, safeDay))
  }

  const switchCalendarType = (next: CalendarType) => {
    if (next === calendarType) return
    if (next === 'lunar') {
      const base = localDateTimeToIso(dateText, timeText)
      const parts = base ? lunarPartsFromDate(new Date(base)) : lunarPartsFromDate(defaultStart())
      setLunarYear(parts.year)
      setLunarMonth(parts.month)
      setLunarDay(parts.day)
    } else {
      const solar = lunarToSolarParts(lunarYear, lunarMonth, lunarDay)
      if (solar) {
        setDateText(`${String(solar.year).padStart(4, '0')}-${String(solar.month).padStart(2, '0')}-${String(solar.day).padStart(2, '0')}`)
      }
    }
    setCalendarType(next)
    setErrors({})
  }

  const selectQuickLead = (minutes: number) => {
    setLeadMinutes(minutes)
    setCustomLead(String(minutes))
  }

  const handleCustomLeadChange = (raw: string) => {
    setCustomLead(raw)
    if (raw.trim() === '') return
    const value = Number(raw)
    if (Number.isInteger(value)) setLeadMinutes(value)
  }

  const validate = (): { input?: EventInput; errors: Record<string, string> } => {
    const nextErrors: Record<string, string> = {}
    const trimmedTitle = title.trim()
    if (trimmedTitle.length < EVENT_LIMITS.titleMin || trimmedTitle.length > EVENT_LIMITS.titleMax) {
      nextErrors.title = `标题需为 ${EVENT_LIMITS.titleMin}–${EVENT_LIMITS.titleMax} 个字符`
    }
    if (!/^\d{2}:\d{2}$/.test(timeText)) nextErrors.time = '请选择有效的时间'

    let targetIso: string | null = null
    let lunarDate: string | null = null
    if (calendarType === 'lunar') {
      if (!isValidLunarDate(lunarYear, lunarMonth, lunarDay)) {
        nextErrors.date = '该农历日期不存在，请检查月份与日号'
      } else {
        lunarDate = `${String(lunarYear).padStart(4, '0')}-${String(lunarMonth).padStart(2, '0')}-${String(lunarDay).padStart(2, '0')}`
        targetIso = lunarToIsoDateTime({ year: lunarYear, month: lunarMonth, day: lunarDay }, timeText)
        if (!targetIso) nextErrors.date = '农历日期时间无效'
      }
    } else {
      targetIso = localDateTimeToIso(dateText, timeText)
      if (!targetIso) nextErrors.date = '请选择有效的公历日期与时间'
    }
    if (targetIso && Date.parse(targetIso) <= Date.now()) {
      nextErrors.date = '目标时间必须晚于当前时间'
    }
    if (notes.length > EVENT_LIMITS.notesMax) nextErrors.notes = `备注最多 ${EVENT_LIMITS.notesMax} 个字符`

    const trimmedLead = customLead.trim()
    const leadValue = trimmedLead === '' ? leadMinutes : Number(trimmedLead)
    if (!Number.isInteger(leadValue) || leadValue < EVENT_LIMITS.leadMin || leadValue > EVENT_LIMITS.leadMax) {
      nextErrors.reminderLeadMinutes = `提前量需为 ${EVENT_LIMITS.leadMin}–${EVENT_LIMITS.leadMax} 的整数分钟`
    }

    if (Object.keys(nextErrors).length > 0 || !targetIso) return { errors: nextErrors }

    return {
      errors: {},
      input: {
        title: trimmedTitle,
        targetDate: targetIso,
        calendarType,
        lunarDate,
        repeatRule,
        pinned,
        category,
        colorToken,
        notes: notes.trim(),
        reminderEnabled,
        reminderLeadMinutes: leadValue,
      },
    }
  }

  const handleSubmit = async (submitEvent: FormEvent<HTMLFormElement>) => {
    submitEvent.preventDefault()
    if (pending) return
    setFormError(null)
    const result = validate()
    setErrors(result.errors)
    if (!result.input) {
      setFormError('请先修正表单中标红的内容')
      return
    }
    setPending(true)
    try {
      const response = await onSubmit(result.input, event?.id ?? null)
      if (!response.ok) {
        setErrors(response.fields ?? {})
        setFormError(response.error ?? '保存失败，请稍后重试')
        return
      }
      onClose()
    } finally {
      setPending(false)
    }
  }

  return (
    <GlassDialog open={open} onOpenChange={(next) => { if (!next) requestClose() }} dismissible={!pending}>
      <GlassDialogContent className="dialog-pane" tint={0.82}>
        <GlassDialogTitle className="dialog-title">{event ? '编辑倒数日' : '新建倒数日'}</GlassDialogTitle>
        <GlassDialogDescription>
          {calendarType === 'lunar'
            ? '选择农历年月日与本地时间；系统会换算并保存对应的公历时刻。'
            : '目标时间按你的本地时区解释，服务端以 UTC 存储。'}
        </GlassDialogDescription>

        <form className="dialog-form" onSubmit={handleSubmit} noValidate>
          <div className="dialog-scroll">
            <div className="field">
              <label className="field-label" htmlFor="event-title">标题</label>
              <input
                id="event-title"
                className="glass-field"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：产品发布日"
                maxLength={EVENT_LIMITS.titleMax}
                autoComplete="off"
                aria-invalid={!!errors.title}
                aria-describedby={errors.title ? 'event-title-error' : undefined}
                autoFocus
              />
              {errors.title && <p id="event-title-error" className="field-error">{errors.title}</p>}
            </div>

            {calendarType === 'solar' ? (
              <div className="field-row">
                <div className="field">
                  <label className="field-label" htmlFor="event-date">公历日期</label>
                  <input
                    id="event-date"
                    type="date"
                    className="glass-field"
                    value={dateText}
                    onChange={(e) => setDateText(e.target.value)}
                    min={formatDateForInput(new Date())}
                    aria-invalid={!!errors.date}
                  />
                  {errors.date && <p id="event-date-error" className="field-error" role="alert">{errors.date}</p>}
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="event-time">时间（本地）</label>
                  <input
                    id="event-time"
                    type="time"
                    className="glass-field"
                    value={timeText}
                    onChange={(e) => setTimeText(e.target.value)}
                    step={60}
                    aria-invalid={!!errors.time}
                  />
                  {errors.time && <p className="field-error">{errors.time}</p>}
                </div>
              </div>
            ) : (
              <>
                <div className="field">
                  <span className="field-label" id="lunar-date-label">农历日期（年 / 月 / 日）</span>
                  <div className="field-row field-row--three" role="group" aria-labelledby="lunar-date-label">
                    <select
                      className="glass-field"
                      aria-label="农历年份"
                      value={lunarYear}
                      onChange={(e) => changeLunar(Number(e.target.value), lunarMonth, lunarDay)}
                    >
                      {lunarYearOptions.map((year) => (
                        <option key={year} value={year}>{year} 年</option>
                      ))}
                    </select>
                    <select
                      className="glass-field"
                      aria-label="农历月份"
                      value={lunarMonth}
                      onChange={(e) => changeLunar(lunarYear, Number(e.target.value), lunarDay)}
                    >
                      {LUNAR_MONTH_NAMES.map((name, index) => (
                        <option key={name} value={index + 1}>{name}</option>
                      ))}
                    </select>
                    <select
                      className="glass-field"
                      aria-label="农历日"
                      value={Math.min(lunarDay, maxLunarDay)}
                      onChange={(e) => changeLunar(lunarYear, lunarMonth, Number(e.target.value))}
                    >
                      {Array.from({ length: maxLunarDay }, (_, index) => index + 1).map((day) => (
                        <option key={day} value={day}>{day} 日</option>
                      ))}
                    </select>
                  </div>
                  {errors.date && <p id="event-date-error" className="field-error" role="alert">{errors.date}</p>}
                </div>
                <div className="field-row">
                  <div className="field">
                    <label className="field-label" htmlFor="event-time">时间（本地）</label>
                    <input
                      id="event-time"
                      type="time"
                      className="glass-field"
                      value={timeText}
                      onChange={(e) => setTimeText(e.target.value)}
                      step={60}
                      aria-invalid={!!errors.time}
                    />
                    {errors.time && <p className="field-error">{errors.time}</p>}
                  </div>
                </div>
              </>
            )}

            <div className="field">
              <span className="field-label" id="calendar-type-label">日期类型</span>
              <div className="plain-segment" role="group" aria-labelledby="calendar-type-label">
                {CALENDAR_TYPES.map((type) => (
                  <button
                    key={type}
                    type="button"
                    className="plain-segment__item"
                    aria-pressed={calendarType === type}
                    onClick={() => switchCalendarType(type)}
                  >
                    {type === 'solar' ? '公历' : '农历'}
                  </button>
                ))}
              </div>
              <p className="field-hint">
                {calendarType === 'lunar' && isValidLunarDate(lunarYear, lunarMonth, lunarDay) && lunarToSolarParts(lunarYear, lunarMonth, lunarDay)
                  ? `对应公历：${lunarToSolarParts(lunarYear, lunarMonth, lunarDay)!.year}-${String(lunarToSolarParts(lunarYear, lunarMonth, lunarDay)!.month).padStart(2, '0')}-${String(lunarToSolarParts(lunarYear, lunarMonth, lunarDay)!.day).padStart(2, '0')}（按本地时区）`
                  : '农历事件会同时保留 calendarType 与 lunarDate；重复事件由服务端按农历周期滚动。'}
              </p>
            </div>

            <div className="field-row">
              <div className="field">
                <label className="field-label" htmlFor="event-repeat">重复规则</label>
                <select
                  id="event-repeat"
                  className="glass-field"
                  value={repeatRule}
                  onChange={(e) => setRepeatRule(e.target.value as RepeatRule)}
                >
                  {REPEAT_RULES.map((rule) => (
                    <option key={rule} value={rule}>{REPEAT_LABELS[rule]}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="field-label" htmlFor="event-category">分类</label>
                <select
                  id="event-category"
                  className="glass-field"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as EventCategory)}
                >
                  {CATEGORY_ORDER.map((item) => (
                    <option key={item} value={item}>{CATEGORY_LABELS[item]}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field">
              <span className="field-label" id="color-token-label">卡片颜色</span>
              <div className="color-choices" role="group" aria-labelledby="color-token-label">
                {COLOR_TOKENS.map((token) => (
                  <button
                    key={token}
                    type="button"
                    className={`color-choice ${colorClass(token)}`}
                    aria-label={COLOR_LABELS[token]}
                    aria-pressed={colorToken === token}
                    title={COLOR_LABELS[token]}
                    onClick={() => setColorToken(token)}
                  >
                    <span className="color-choice__swatch" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="event-notes">备注</label>
              <textarea
                id="event-notes"
                className="glass-field"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="可选，最多 200 字"
                maxLength={EVENT_LIMITS.notesMax}
                rows={3}
                aria-invalid={!!errors.notes}
              />
              <p className="field-hint">{notes.length} / {EVENT_LIMITS.notesMax}</p>
              {errors.notes && <p className="field-error">{errors.notes}</p>}
            </div>

            <label className="checkbox-row" htmlFor="event-pinned">
              <span className="checkbox-row__text">
                <span className="checkbox-row__label">置顶事件</span>
                <span className="field-hint">置顶后排在列表最前</span>
              </span>
              <input id="event-pinned" type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
            </label>

            <label className="checkbox-row" htmlFor="event-reminder">
              <span className="checkbox-row__text">
                <span className="checkbox-row__label">开启提醒</span>
                <span className="field-hint">仅在页面保持打开时可靠触发；页面重新可见时立即补检</span>
              </span>
              <input id="event-reminder" type="checkbox" checked={reminderEnabled} onChange={(e) => setReminderEnabled(e.target.checked)} />
            </label>

            {reminderEnabled && (
              <div className="field">
                <span className="field-label" id="lead-options-label">提前提醒</span>
                <div className="quick-leads" role="group" aria-labelledby="lead-options-label">
                  {LEAD_QUICK_OPTIONS.map((option) => (
                    <button
                      key={option.minutes}
                      type="button"
                      className="quick-lead"
                      aria-pressed={leadMinutes === option.minutes}
                      onClick={() => selectQuickLead(option.minutes)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <div className="field-row">
                  <div className="field">
                    <label className="field-label" htmlFor="event-lead-custom">自定义（分钟，1–10080）</label>
                    <input
                      id="event-lead-custom"
                      type="number"
                      inputMode="numeric"
                      min={EVENT_LIMITS.leadMin}
                      max={EVENT_LIMITS.leadMax}
                      step={1}
                      className="glass-field"
                      value={customLead}
                      onChange={(e) => handleCustomLeadChange(e.target.value)}
                      onBlur={() => { if (customLead.trim() === '') setCustomLead(String(leadMinutes)) }}
                      aria-invalid={!!errors.reminderLeadMinutes}
                    />
                  </div>
                  <div className="field">
                    <span className="field-label">当前提前量</span>
                    <p className="glass-field" style={{ display: 'flex', alignItems: 'center' }} aria-live="polite">
                      {Number.isInteger(leadMinutes) && leadMinutes >= EVENT_LIMITS.leadMin && leadMinutes <= EVENT_LIMITS.leadMax
                        ? formatLeadMinutes(leadMinutes)
                        : '无效'}
                    </p>
                  </div>
                </div>
                {errors.reminderLeadMinutes && <p className="field-error" role="alert">{errors.reminderLeadMinutes}</p>}
              </div>
            )}
          </div>

          {formError && <p className="form-error" role="alert">{formError}</p>}

          <GlassDialogFooter>
            <HapticButton type="button" onClick={requestClose} disabled={pending}>取消</HapticButton>
            <HapticButton
              type="submit"
              material="tinted"
              className="bg-[var(--accent)] text-[var(--on-accent)]"
              disabled={pending}
              aria-busy={pending}
            >
              {pending ? '保存中…' : event ? '保存修改' : '创建倒数日'}
            </HapticButton>
          </GlassDialogFooter>
        </form>
      </GlassDialogContent>
    </GlassDialog>
  )
}

export default EventFormDialog
