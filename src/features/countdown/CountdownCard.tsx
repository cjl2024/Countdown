import { useEffect, useRef, type KeyboardEvent } from 'react'
import { GlassCard } from '@/components/liquid-glass'
import { BellIcon, PinIcon, RepeatIcon } from '@/components/icons'
import { useHaptic } from '@/features/haptic/useHaptic'
import type { CountdownEvent } from '@/shared/types'
import { CATEGORY_LABELS, DAY_MS, REPEAT_LABELS, colorClass, formatShortDateTime } from '@/lib/format'

export type CountdownCardProps = {
  event: CountdownEvent
  /** 列表共用的当前时间（毫秒），避免每张卡片各自启动 rAF。 */
  now: number
  onOpen: (event: CountdownEvent) => void
  /** 已过期（非重复事件或当前周期已结束）。 */
  expired?: boolean
}

/**
 * CountdownCard —— 玻璃倒数日卡片。
 * 显示标题、分类色点、剩余天数（Math.ceil）、到期时刻、置顶与提醒图标；
 * 整卡可点击/键盘可达，点击后进入详情。玻璃材质来自 GlassCard（内容层，参数变化较克制）。
 */
export function CountdownCard({ event, now, onOpen, expired = false }: CountdownCardProps) {
  const haptic = useHaptic()
  const cardRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const element = cardRef.current
    if (!element || !haptic.enabled) return
    return haptic.attach(element)
  }, [haptic.enabled, haptic.attach])

  const targetMs = Date.parse(event.targetDate)
  const remaining = Number.isFinite(targetMs) ? Math.max(0, targetMs - now) : 0
  const days = Number.isFinite(targetMs) ? Math.max(0, Math.ceil(remaining / DAY_MS)) : 0
  const isExpired = expired || remaining <= 0
  const handleOpen = () => {
    haptic.impact('light')
    onOpen(event)
  }
  const onKeyDown = (keyEvent: KeyboardEvent<HTMLDivElement>) => {
    if (keyEvent.key === 'Enter' || keyEvent.key === ' ') {
      keyEvent.preventDefault()
      handleOpen()
    }
  }

  const metaLine = event.calendarType === 'lunar' && event.lunarDate
    ? `农历 ${event.lunarDate}`
    : REPEAT_LABELS[event.repeatRule]

  return (
    <GlassCard
      ref={cardRef}
      role="button"
      tabIndex={0}
      aria-label={`${event.title}，${isExpired ? '已到期' : `还有 ${days} 天`}，${formatShortDateTime(event.targetDate)}`}
      className={`event-card relative ${isExpired ? 'event-card--expired' : ''}`}
      onClick={handleOpen}
      onKeyDown={onKeyDown}
    >
      <div className="event-card__top">
        <span className={`category-dot ${colorClass(event.colorToken)}`} aria-hidden="true" />
        <span className="event-category">{CATEGORY_LABELS[event.category]}</span>
        <span className="event-card__spacer" />
        <span className="event-card__marks">
          {event.repeatRule !== 'none' && (
            <span className="event-card__mark" title={`重复：${REPEAT_LABELS[event.repeatRule]}`}>
              <RepeatIcon aria-hidden="true" />
              <span className="sr-only">重复：{REPEAT_LABELS[event.repeatRule]}</span>
            </span>
          )}
          {event.pinned && (
            <span className="event-card__mark">
              <PinIcon aria-hidden="true" />
              <span>置顶</span>
            </span>
          )}
          {event.reminderEnabled && (
            <span className="event-card__mark" title="已开启提醒">
              <BellIcon aria-hidden="true" />
              <span className="sr-only">已开启提醒</span>
            </span>
          )}
        </span>
      </div>

      <h3 className="event-title">{event.title}</h3>

      {event.notes.trim() && <p className="event-notes">{event.notes.trim()}</p>}

      <div className="event-card__bottom">
        {isExpired ? (
          <span className="event-days" aria-label="已到期">
            已到期
          </span>
        ) : (
          <span className="event-days" aria-label={`剩余 ${days} 天`}>
            {days}
            <span className="event-days__unit">天</span>
          </span>
        )}
        <span className="event-when">
          <span>{formatShortDateTime(event.targetDate)}</span>
          <span>{metaLine}</span>
        </span>
      </div>
    </GlassCard>
  )
}

export default CountdownCard
