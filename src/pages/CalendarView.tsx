import { useEffect, useMemo, useState } from 'react'
import { GlassCard } from '@/components/liquid-glass'
import { HapticButton } from '@/components/HapticButton'
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon } from '@/components/icons'
import { useHaptic } from '@/features/haptic/useHaptic'
import { CATEGORY_LABELS, REPEAT_LABELS, colorClass, formatMonthTitle, formatTime, localDateKey, localDateKeyFromIso } from '@/lib/format'
import type { CountdownEvent } from '@/shared/types'

export type CalendarViewProps = {
  events: CountdownEvent[]
  loading: boolean
  onOpen: (event: CountdownEvent) => void
  /** 在选中的本地日期新建事件（仅不早于今天的日期显示按钮）。 */
  onCreateAtDate?: (dateKey: string) => void
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'] as const

type CalendarCell = {
  key: string
  date: Date
  day: number
  outside: boolean
}

function parseKey(key: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key)
  if (!match) return new Date()
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
}

function buildCells(year: number, month: number): CalendarCell[] {
  const first = new Date(year, month - 1, 1)
  // 周一为一周第一天：getDay() 的周日=0，换算为 (day + 6) % 7。
  const offset = (first.getDay() + 6) % 7
  const cells: CalendarCell[] = []
  for (let index = 0; index < 42; index += 1) {
    const date = new Date(year, month - 1, 1 - offset + index)
    cells.push({
      key: localDateKey(date),
      date,
      day: date.getDate(),
      outside: date.getMonth() !== month - 1,
    })
  }
  return cells
}

function formatSelected(key: string): string {
  const date = parseKey(key)
  try {
    return new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' }).format(date)
  } catch {
    return key
  }
}

/**
 * CalendarView —— 月历视图。
 * 以本地时区把事件归入日期，有事件的日期用玻璃色点（按事件 colorToken）标记；
 * 点击日期筛选下方列表；月份切换使用左右 GlassButton，月份标题为文本。
 */
export function CalendarView({ events, loading, onOpen, onCreateAtDate }: CalendarViewProps) {
  const haptic = useHaptic()
  const todayKey = localDateKey(new Date())
  const today = new Date()
  const [viewYear, setViewYear] = useState(today.getFullYear())
  const [viewMonth, setViewMonth] = useState(today.getMonth() + 1)
  const [selectedKey, setSelectedKey] = useState<string | null>(todayKey)

  const cells = useMemo(() => buildCells(viewYear, viewMonth), [viewYear, viewMonth])

  const eventsByDay = useMemo(() => {
    const map = new Map<string, CountdownEvent[]>()
    for (const event of events) {
      if (!Number.isFinite(Date.parse(event.targetDate))) continue
      const key = localDateKeyFromIso(event.targetDate)
      const list = map.get(key)
      if (list) list.push(event)
      else map.set(key, [event])
    }
    for (const list of map.values()) list.sort((a, b) => Date.parse(a.targetDate) - Date.parse(b.targetDate))
    return map
  }, [events])

  // 事件列表变化时，若当前选中日期离开本月或事件被删，保持选择但列表自然刷新。
  useEffect(() => {
    if (!selectedKey) return
    const selected = parseKey(selectedKey)
    if (selected.getFullYear() !== viewYear || selected.getMonth() + 1 !== viewMonth) {
      setSelectedKey(null)
    }
  }, [viewYear, viewMonth, selectedKey])

  const changeMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth - 1 + delta, 1)
    setViewYear(next.getFullYear())
    setViewMonth(next.getMonth() + 1)
    setSelectedKey(null)
  }

  const goToday = () => {
    const now = new Date()
    setViewYear(now.getFullYear())
    setViewMonth(now.getMonth() + 1)
    setSelectedKey(localDateKey(now))
  }

  const selectCell = (cell: CalendarCell) => {
    haptic.selection()
    if (cell.outside) {
      setViewYear(cell.date.getFullYear())
      setViewMonth(cell.date.getMonth() + 1)
    }
    setSelectedKey(cell.key)
  }

  const selectedEvents = selectedKey ? eventsByDay.get(selectedKey) ?? [] : []
  const canCreateOnSelected = !!selectedKey && selectedKey >= todayKey

  return (
    <div className="page page-fade">
      <header className="page-header">
        <div className="page-header__text">
          <h1 className="app-title">日历</h1>
          <p className="app-subtitle">按月查看事件分布，点击日期筛选下方列表</p>
        </div>
      </header>

      <div className="calendar-layout">
        <GlassCard className="calendar-card">
          <div className="calendar-head">
            <HapticButton
              size="md"
              className="w-10 !px-0"
              aria-label="上个月"
              icon={<ChevronLeftIcon />}
              onClick={() => changeMonth(-1)}
            />
            <h2 className="calendar-month" aria-live="polite">{formatMonthTitle(viewYear, viewMonth)}</h2>
            <HapticButton
              size="md"
              className="w-10 !px-0"
              aria-label="下个月"
              icon={<ChevronRightIcon />}
              onClick={() => changeMonth(1)}
            />
          </div>

          <div className="calendar-grid" role="grid" aria-label={`${viewYear} 年 ${viewMonth} 月日历`}>
            {WEEKDAYS.map((day) => (
              <span key={day} className="calendar-weekday" role="columnheader" aria-label={`星期${day}`}>
                {day}
              </span>
            ))}
            {cells.map((cell) => {
              const dayEvents = eventsByDay.get(cell.key) ?? []
              const uniqueColors: string[] = []
              for (const event of dayEvents) {
                if (!uniqueColors.includes(event.colorToken)) uniqueColors.push(event.colorToken)
                if (uniqueColors.length >= 3) break
              }
              const isToday = cell.key === todayKey
              const isSelected = cell.key === selectedKey
              return (
                <button
                  key={cell.key}
                  type="button"
                  role="gridcell"
                  className={`calendar-day ${cell.outside ? 'calendar-day--outside' : ''} ${isToday ? 'calendar-day--today' : ''} ${isSelected ? 'calendar-day--selected' : ''}`}
                  aria-label={`${cell.date.getFullYear()} 年 ${cell.date.getMonth() + 1} 月 ${cell.day} 日，${dayEvents.length} 个事件`}
                  aria-pressed={isSelected}
                  aria-current={isToday ? 'date' : undefined}
                  onClick={() => selectCell(cell)}
                >
                  <span>{cell.day}</span>
                  {uniqueColors.length > 0 && (
                    <span className="calendar-dots" aria-hidden="true">
                      {uniqueColors.map((token) => (
                        <span key={token} className={`calendar-dot ${colorClass(token)}`} />
                      ))}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          <div className="toolbar-row toolbar-row--between">
            <span className="text-small text-muted">色点表示当天有倒数日，最多显示 3 种颜色。</span>
            <HapticButton size="sm" onClick={goToday}>回到今天</HapticButton>
          </div>
        </GlassCard>

        <GlassCard className="calendar-card calendar-side">
          <p className="calendar-selected-label">
            {selectedKey ? formatSelected(selectedKey) : '点击左侧日期查看当天事件'}
            {selectedKey && selectedEvents.length > 0 ? ` · ${selectedEvents.length} 个事件` : ''}
          </p>

          {loading && events.length === 0 ? (
            <div className="calendar-event-list" role="status" aria-label="正在加载事件">
              {[0, 1, 2].map((index) => (
                <div key={index} className="skeleton" style={{ height: 64 }} aria-hidden="true" />
              ))}
            </div>
          ) : selectedKey && selectedEvents.length > 0 ? (
            <div className="calendar-event-list">
              {selectedEvents.map((event) => {
                const expired = Date.parse(event.targetDate) <= Date.now()
                return (
                  <button
                    key={event.id}
                    type="button"
                    className="calendar-event"
                    style={expired ? { opacity: 0.62 } : undefined}
                    onClick={() => {
                      haptic.impact('light')
                      onOpen(event)
                    }}
                  >
                    <span className={`category-dot ${colorClass(event.colorToken)}`} aria-hidden="true" />
                    <span className="calendar-event__body">
                      <span className="calendar-event__title">{event.title}</span>
                      <span className="calendar-event__time">
                        {formatTime(event.targetDate)} · {CATEGORY_LABELS[event.category]} · {event.calendarType === 'lunar' ? `农历 ${event.lunarDate ?? ''}` : REPEAT_LABELS[event.repeatRule]}
                        {expired ? ' · 已到期' : ''}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          ) : (
            <p className="section-caption">
              {selectedKey ? '这一天没有倒数日。' : '选择任意日期后，这里会列出当天的倒数日。'}
            </p>
          )}

          {canCreateOnSelected && onCreateAtDate && selectedKey && (
            <div className="button-row">
              <HapticButton
                size="sm"
                icon={<PlusIcon />}
                iconPosition="start"
                onClick={() => onCreateAtDate(selectedKey)}
              >
                在这一天新建
              </HapticButton>
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  )
}

export default CalendarView
