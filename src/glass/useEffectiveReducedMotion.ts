import { useEffect, useState } from 'react'
import { useGlassParams } from '@/glass/useGlassParams'

/**
 * 是否应减弱动效：设置页开关为 true，或系统 prefers-reduced-motion: reduce。
 * 系统偏好始终被尊重；JS 驱动的 motion 过渡与 CSS 动画都读取这个结果。
 */
export function useEffectiveReducedMotion(): boolean {
  const { settings } = useGlassParams()
  const [systemReduced, setSystemReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false
    try {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches
    } catch {
      return false
    }
  })

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => setSystemReduced(query.matches)
    onChange()
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', onChange)
      return () => query.removeEventListener('change', onChange)
    }
    // 旧版 Safari：addListener 回落。
    query.addListener(onChange)
    return () => query.removeListener(onChange)
  }, [])

  return settings.reduceMotion || systemReduced
}
