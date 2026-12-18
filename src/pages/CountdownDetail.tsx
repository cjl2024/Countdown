import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { GlassCard } from '@/components/liquid-glass'
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from '@/components/liquid-glass/glass-dialog'
import { HapticButton } from '@/components/HapticButton'
import { ArrowLeftIcon, BellIcon, EditIcon, TrashIcon } from '@/components/icons'
import { useCountdown } from '@/features/countdown/useCountdown'
import { useHaptic } from '@/features/haptic/useHaptic'
import { useEffectiveReducedMotion } from '@/glass/useEffectiveReducedMotion'
import { CATEGORY_LABELS, COLOR_LABELS, REPEAT_LABELS, colorClass, formatDateTime, formatLeadMinutes } from '@/lib/format'
import type { CountdownEvent } from '@/shared/types'

export type CountdownDetailProps = {
  event: CountdownEvent | null
  loading: boolean
  onBack: () => void
  onEdit: (event: CountdownEvent) => void
  onDelete: (event: CountdownEvent) => void
  /** 倒计时到 0 时立即触发一次提醒检查（由 App 传入 reminderScheduler.checkNow）。 */
  onExpiredTick?: () => void
}

function Digit({ value, reduced }: { value: number; reduced: boolean }) {
  const digits = String(value).padStart(2, '0').length
  return (
    <span className="countdown-value tabular" data-digits={digits} aria-label={String(value)}>
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span
          key={value}
          className="inline-block"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: reduced ? 0.1 : 0.15, ease: [0.2, 0.8, 0.2, 1] }}
        >
          {String(value).padStart(2, '0')}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}

/**
 * CountdownDetail —— 大号跳秒倒计时页面。
 * 四个数字块使用 GlassCard；每秒切换用 motion 的 AnimatePresence 做 150ms opacity + translateY，
 * 不做翻转。目标到期后显示「已到期」与更强的视觉脉冲，并通知调度器立即检查/滚动。
 */
export function CountdownDetail({ event, loading, onBack, onEdit, onDelete, onExpiredTick }: CountdownDetailProps) {
  const haptic = useHaptic()
  const reduced = useEffectiveReducedMotion()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const countdown = useCountdown(event?.targetDate, onExpiredTick)

  if (loading && !event) {
    return (
      <div className="page detail-page page-fade" role="status" aria-label="正在加载倒数日">
        <div className="skeleton skeleton-line skeleton-line--short" />
        <div className="skeleton skeleton-line skeleton-line--title" />
        <div className="countdown-grid">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="skeleton" style={{ height: 112 }} aria-hidden="true" />
          ))}
        </div>
        <div className="skeleton skeleton-line skeleton-line--mid" />
      </div>
    )
  }

  if (!event) {
    return (
      <div className="page page-fade">
        <GlassCard className="empty-card">
          <p>没有找到这条倒数日，可能已被删除。</p>
          <HapticButton icon={<ArrowLeftIcon />} iconPosition="start" onClick={onBack}>返回列表</HapticButton>
        </GlassCard>
      </div>
    )
  }

  const cells = [
    { label: '天', value: countdown.days, aria: '天' },
    { label: '时', value: countdown.hours, aria: '小时' },
    { label: '分', value: countdown.minutes, aria: '分钟' },
    { label: '秒', value: countdown.seconds, aria: '秒' },
  ] as const

  const infoItems: { label: string; value: string }[] = [
    { label: '目标时刻', value: formatDateTime(event.targetDate) },
    { label: '分类 / 颜色', value: `${CATEGORY_LABELS[event.category]} · ${COLOR_LABELS[event.colorToken]}` },
    { label: '重复规则', value: REPEAT_LABELS[event.repeatRule] },
    {
      label: '提醒',
      value: event.reminderEnabled
        ? event.reminderLeadMinutes >= 60
          ? `提前 ${formatLeadMinutes(event.reminderLeadMinutes)}（${event.reminderLeadMinutes} 分钟）`
          : `提前 ${formatLeadMinutes(event.reminderLeadMinutes)}`
        : '未开启',
    },
  ]
  if (event.calendarType === 'lunar') {
    infoItems.splice(1, 0, { label: '农历日期', value: event.lunarDate ?? '未记录' })
  }
  if (event.notes.trim()) infoItems.push({ label: '备注', value: event.notes.trim() })

  return (
    <div className={`page detail-page page-fade ${countdown.isExpired ? 'detail-page--expired' : ''}`}>
      <div className="toolbar-row toolbar-row--between">
        <HapticButton size="sm" icon={<ArrowLeftIcon />} iconPosition="start" onClick={onBack} aria-label="返回倒数日列表">
          返回列表
        </HapticButton>
        <div className="detail-actions">
          <HapticButton size="sm" icon={<EditIcon />} iconPosition="start" onClick={() => onEdit(event)}>
            编辑
          </HapticButton>
          <HapticButton
            size="sm"
            icon={<TrashIcon />}
            iconPosition="start"
            className="text-[var(--danger)]"
            onClick={() => setConfirmOpen(true)}
          >
            删除
          </HapticButton>
        </div>
      </div>

      <header className="detail-head">
        <div className="detail-badges">
          <span className="detail-badge">
            <span className={`category-dot ${colorClass(event.colorToken)}`} aria-hidden="true" />
            {CATEGORY_LABELS[event.category]}
          </span>
          <span className="detail-badge">{repeatRuleLabel(event)}</span>
          {event.reminderEnabled && (
            <span className="detail-badge">
              <BellIcon width={14} height={14} aria-hidden="true" />
              提前 {formatLeadMinutes(event.reminderLeadMinutes)}
            </span>
          )}
        </div>
        <h1 className="detail-title">{event.title}</h1>
        <p className="detail-when">{formatDateTime(event.targetDate)}</p>
      </header>

      {countdown.isExpired && (
        <div className="expired-banner" role="status" aria-live="polite">
          {event.repeatRule !== 'none' ? '已到期 · 正在滚动到下一周期…' : '已到期 · 这个倒数日已结束'}
        </div>
      )}

      <section className="countdown-grid" aria-label="距离目标时间还有">
        {cells.map((cell) => (
          <GlassCard key={cell.label} className="countdown-cell" aria-label={`剩余 ${cell.value} ${cell.aria}`}>
            <Digit value={cell.value} reduced={reduced} />
            <span className="countdown-unit" aria-hidden="true">{cell.label}</span>
          </GlassCard>
        ))}
      </section>

      <section className="detail-info-grid" aria-label="事件信息">
        {infoItems.map((item) => (
          <GlassCard key={item.label} className="info-card">
            <span className="info-card__label">{item.label}</span>
            <span className="info-card__value">{item.value}</span>
          </GlassCard>
        ))}
      </section>

      <p className="footer-note">
        提醒仅在页面保持打开时可靠触发；页面重新可见时会立即补检。关闭页面后不保证准点提醒。
      </p>

      <GlassDialog alert open={confirmOpen} onOpenChange={setConfirmOpen}>
        <GlassDialogContent className="dialog-pane dialog-pane--narrow" tint={0.82}>
          <GlassDialogTitle className="dialog-title">删除这条倒数日？</GlassDialogTitle>
          <GlassDialogDescription>
            「{event.title}」将被永久删除，提醒与重复滚动也会一并停止，且无法恢复。
          </GlassDialogDescription>
          <GlassDialogFooter>
            <GlassDialogClose onClick={() => haptic.impact('light')}>取消</GlassDialogClose>
            <GlassDialogClose
              variant="destructive"
              className="dialog-destructive"
              onClick={() => {
                haptic.notify('warning')
                onDelete(event)
                setConfirmOpen(false)
              }}
            >
              删除倒数日
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </div>
  )
}

function repeatRuleLabel(event: CountdownEvent): string {
  return event.repeatRule === 'none' ? '不重复' : REPEAT_LABELS[event.repeatRule]
}

export default CountdownDetail
