import { forwardRef, useEffect, useRef, type Ref } from 'react'
import { GlassButton, type GlassButtonProps } from '@/components/liquid-glass'
import { useHaptic, type ImpactStyle } from '@/features/haptic/useHaptic'

export type HapticButtonProps = GlassButtonProps & {
  /** 触觉强度，默认 light。 */
  hapticStyle?: ImpactStyle
  /** 不触发触觉（例如纯装饰的开关按钮需要自行处理时）。 */
  silent?: boolean
}

function setRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (typeof ref === 'function') ref(value)
  else if (ref && typeof ref === 'object') (ref as { current: T | null }).current = value
}

/**
 * HapticButton —— GlassButton 的统一包装：
 * - onClick 内调用 haptic.impact('light')（必须在用户手势里）；
 * - 通过 haptic.attach(el) 让 iOS 26.5+ 的真实点击命中隐藏 switch，保证 Taptic Engine 生效；
 * - 关闭设置页「触觉反馈」后自动变 no-op。
 */
export const HapticButton = forwardRef<HTMLButtonElement, HapticButtonProps>(function HapticButton(
  { hapticStyle = 'light', silent = false, onClick, ...rest },
  forwardedRef,
) {
  const haptic = useHaptic()
  const localRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    const element = localRef.current
    if (!element || !haptic.enabled) return
    return haptic.attach(element)
  }, [haptic.enabled, haptic.attach])

  const handleClick: NonNullable<GlassButtonProps['onClick']> = (event, details) => {
    if (!silent) haptic.impact(hapticStyle)
    onClick?.(event, details)
  }

  return (
    <GlassButton
      {...rest}
      ref={(node: HTMLButtonElement | null) => {
        localRef.current = node
        setRef(forwardedRef, node)
      }}
      onClick={handleClick}
    />
  )
})

export default HapticButton
