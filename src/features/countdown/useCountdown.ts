import { useEffect, useMemo, useRef, useState } from 'react'

const DAY_MS = 86_400_000
const HOUR_MS = 3_600_000
const MINUTE_MS = 60_000

export type CountdownState = {
  /** 距目标的真实剩余毫秒数（已过期时为 0）。 */
  remainingMs: number
  totalSeconds: number
  days: number
  hours: number
  minutes: number
  seconds: number
  isExpired: boolean
}

/** 把毫秒差拆成天/时/分/秒；无效或过去的时间返回全 0 并标记已到期。 */
export function splitRemaining(remainingMs: number): CountdownState {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return { remainingMs: 0, totalSeconds: 0, days: 0, hours: 0, minutes: 0, seconds: 0, isExpired: true }
  }
  const ms = Math.floor(remainingMs)
  const totalSeconds = Math.floor(ms / 1000)
  const days = Math.floor(totalSeconds / 86400)
  const hours = Math.floor((totalSeconds % 86400) / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return { remainingMs: ms, totalSeconds, days, hours, minutes, seconds, isExpired: false }
}

/**
 * useCountdown —— 每秒刷新的轻量倒计时。
 *
 * 用 requestAnimationFrame 检查时间，但只有“显示的秒数”变化时才 setState，
 * 避免每帧重渲染，也避免输入被阻塞。页面隐藏时 rAF 自然暂停；重新可见后立即校正。
 * 降级：targetDate 为空或非法 → 返回已到期全 0，不抛异常。
 * onExpire 在剩余时间首次 <= 0 时触发一次；重复事件滚动后 targetDate 变化会重新计时。
 */
export function useCountdown(targetDate: string | null | undefined, onExpire?: () => void): CountdownState {
  const targetMs = useMemo(() => {
    if (!targetDate) return NaN
    return Date.parse(targetDate)
  }, [targetDate])

  const initial = useMemo(() => {
    if (!Number.isFinite(targetMs)) return splitRemaining(0)
    return splitRemaining(targetMs - Date.now())
  }, [targetMs])

  const [remainingMs, setRemainingMs] = useState(initial.remainingMs)
  const onExpireRef = useRef(onExpire)
  onExpireRef.current = onExpire

  useEffect(() => {
    if (!Number.isFinite(targetMs)) {
      setRemainingMs(0)
      return
    }
    let frame = 0
    let lastSecond = -1
    let fired = false
    setRemainingMs(Math.max(0, targetMs - Date.now()))

    const tick = () => {
      const remaining = Math.max(0, targetMs - Date.now())
      const second = Math.floor(remaining / 1000)
      if (second !== lastSecond) {
        lastSecond = second
        setRemainingMs(remaining)
      }
      if (remaining <= 0) {
        if (!fired) {
          fired = true
          onExpireRef.current?.()
        }
        return
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [targetMs])

  const state = useMemo(() => {
    if (!Number.isFinite(targetMs)) return splitRemaining(0)
    return splitRemaining(remainingMs)
  }, [remainingMs, targetMs])

  return state
}

export { DAY_MS, HOUR_MS, MINUTE_MS }
