import { useEffect, useRef } from 'react'
import { GlassLayer, GlassTabs, type GlassTabOption } from '@/components/liquid-glass'
import { CalendarIcon, SettingsIcon, TimerIcon } from '@/components/icons'
import { useHaptic } from '@/features/haptic/useHaptic'

export type NavKey = 'countdown' | 'calendar' | 'settings'

const NAV_OPTIONS: readonly GlassTabOption<NavKey>[] = [
  {
    value: 'countdown',
    label: <span className="nav-label glass-readable">倒计时</span>,
    icon: <TimerIcon aria-hidden="true" />,
    'aria-label': '倒计时',
  },
  {
    value: 'calendar',
    label: <span className="nav-label glass-readable">日历</span>,
    icon: <CalendarIcon aria-hidden="true" />,
    'aria-label': '日历',
  },
  {
    value: 'settings',
    label: <span className="nav-label glass-readable">设置</span>,
    icon: <SettingsIcon aria-hidden="true" />,
    'aria-label': '设置',
  },
]

/**
 * BottomNav —— 移动端与桌面端共用的底部悬浮胶囊导航。
 * 位置由 .nav-wrap 固定：bottom: max(22px, env(safe-area-inset-bottom))、水平居中、宽度上限 420px。
 * 外层 .nav-shell 由 GlassLayer 绘制整颗胶囊玻璃（随设置页六项参数实时变化）；
 * 选中态由 GlassTabs 内部由弹簧物理驱动的滑动玻璃胶囊表示，不重复实现弹簧。
 */
export function BottomNav({ active, onNavigate }: { active: NavKey; onNavigate: (key: NavKey) => void }) {
  const haptic = useHaptic()
  const wrapRef = useRef<HTMLDivElement | null>(null)

  // iOS 26.5+：把真实点击接到内部 GlassTabs 的隐藏 switch 上（不是外层胶囊，避免拦截选项卡点击）。
  useEffect(() => {
    const host = wrapRef.current?.querySelector<HTMLElement>('.nav-tabs[data-glass-host]')
    if (!host || !haptic.enabled) return
    return haptic.attach(host)
  }, [haptic.enabled, haptic.attach])

  return (
    <div className="nav-wrap" ref={wrapRef}>
      <div className="nav-shell" data-glass-host="">
        <GlassLayer material="clear" tint={0.42} swell={false} pull={false} layer="control" />
        <GlassTabs<NavKey>
          aria-label="主导航"
          className="nav-tabs"
          size="lg"
          value={active}
          options={NAV_OPTIONS}
          highlightClassName="bg-[color-mix(in_oklch,var(--neutral-0)_48%,transparent)] dark:bg-[color-mix(in_oklch,var(--neutral-0)_20%,transparent)]"
          onValueChange={(key) => {
            haptic.selection()
            onNavigate(key)
          }}
        />
      </div>
    </div>
  )
}

export default BottomNav
