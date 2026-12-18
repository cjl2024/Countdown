import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useHaptic as useTapptHaptic, type ImpactStyle, type NotificationType } from '@mxerf/tappt/react'
import { useGlassParams } from '@/glass/useGlassParams'

/**
 * useHaptic —— 封装 @mxerf/tappt 的触觉反馈。
 *
 * 权限模型：Web 端没有震动权限弹窗；调用必须发生在用户手势（onClick）内，
 * 否则浏览器会静默拦截。设置页关闭「触觉反馈」后，所有调用变为 no-op（不震动、不降级音频）。
 * 支持矩阵：Android / 桌面 Chromium → navigator.vibrate；iOS Safari 17.4+ → 隐藏 switch 的
 * Taptic Engine；iOS 26.5+ → attach(el) 把真实点击带到 switch 上；其余环境 tappt 自动 noop。
 */
export function useHaptic() {
  const raw = useTapptHaptic()
  const { settings } = useGlassParams()
  const enabled = settings.hapticEnabled

  // isSupported 是惰性能力探测；失败按不支持处理。
  const supported = useMemo(() => {
    try {
      return raw.isSupported()
    } catch {
      return false
    }
  }, [raw])

  const impact = useCallback(
    (style: ImpactStyle = 'light') => {
      if (!enabled) return
      try {
        raw.impact(style)
      } catch {
        // 触觉失败不能影响主操作。
      }
    },
    [enabled, raw],
  )

  const selection = useCallback(() => {
    if (!enabled) return
    try {
      raw.selection()
    } catch {
      // 忽略平台差异。
    }
  }, [enabled, raw])

  const notify = useCallback(
    (type: NotificationType = 'success') => {
      if (!enabled) return
      try {
        raw.notify(type)
      } catch {
        // 忽略平台差异。
      }
    },
    [enabled, raw],
  )

  /** iOS 26.5+：把元素真正包进 switch 覆盖层；返回解绑函数。 */
  const attach = useCallback(
    (element: HTMLElement | null): (() => void) => {
      if (!element || !enabled) return () => {}
      try {
        return raw.attach(element)
      } catch {
        return () => {}
      }
    },
    [enabled, raw],
  )

  return { impact, selection, notify, attach, enabled, supported }
}

export type HapticApi = ReturnType<typeof useHaptic>
export type { ImpactStyle, NotificationType }

/**
 * 给内部自带 data-glass-host 的组合控件（GlassTabs 等）挂在 iOS 26.5+ 上可命中的 switch 覆盖层。
 * 用法：const ref = useHapticGroup<HTMLDivElement>()；把 ref 放在包含 GlassTabs 的普通容器上。
 */
export function useHapticGroup<T extends HTMLElement>() {
  const haptic = useHaptic()
  const ref = useRef<T | null>(null)
  useEffect(() => {
    const root = ref.current
    if (!root || !haptic.enabled) return
    const host = root.matches('[data-glass-host]') ? root : root.querySelector<HTMLElement>('[data-glass-host]')
    if (!host) return
    return haptic.attach(host)
  }, [haptic.enabled, haptic.attach])
  return ref
}
