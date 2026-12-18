import { useEffect, useRef } from 'react'
import { api } from '@/config/api'
import type { CountdownEvent } from '@/shared/types'

export type ReminderSchedulerOptions = {
  /** 提前提醒成功领取（服务端已写入 remindedAt）时回调。 */
  onLead?: (event: CountdownEvent, updated: CountdownEvent | null) => void
  /** 到期时回调；rolled=true 表示重复事件已在服务端滚到下一周期。 */
  onExpired?: (event: CountdownEvent, rolled: boolean, updated: CountdownEvent | null) => void
  /** 需要重新拉取事件列表（滚动、跨标签页写入后）。 */
  onRefresh?: () => void
  /** 网络或服务端异常；调用方自行节流提示。 */
  onError?: (message: string) => void
}

/**
 * useReminderScheduler —— 页面打开期间的提醒调度器。
 *
 * 能力边界（写死）：只在页面打开且未被浏览器冻结时可靠触发；关闭页面 / 后台冻结不保证准点。
 * 机制：每 30 秒轮询一次 + visibilitychange 重新可见立即补检 + 最近到期时刻的精确 setTimeout。
 * 不依赖后台精确 setInterval（后台会被节流到 >= 1 分钟）。
 *
 * 防重与滚动：
 * - 提前提醒调用 POST /:id/remind，服务端原子写 remindedAt；多标签页只有一个 claimed=true。
 * - 到期调用 POST /:id/expire：重复事件在服务端滚动并清空 remindedAt；非重复事件首次写 remindedAt。
 * - 本 hook 用 ref 记录“本会话已提前提醒 / 已到期通知”的 id，避免 30s 轮询重复提示；
 *   刷新页面后，已写 remindedAt 的提前提醒不会再次领取，已到期的非重复事件不会再次通知。
 */
export function useReminderScheduler(events: CountdownEvent[], options: ReminderSchedulerOptions, enabled = true) {
  const eventsRef = useRef(events)
  eventsRef.current = events
  const optionsRef = useRef(options)
  optionsRef.current = options
  const checkRef = useRef<() => Promise<void>>(async () => {})
  const busyRef = useRef(false)
  /** 本会话内已成功领取提前提醒的事件 id。 */
  const advanceClaimedRef = useRef<Set<string>>(new Set())
  /** 本会话内已发出“已到期”通知的事件 id。 */
  const expireNotifiedRef = useRef<Set<string>>(new Set())
  const lastErrorAtRef = useRef(0)

  const reportError = (error: unknown) => {
    const now = Date.now()
    if (now - lastErrorAtRef.current < 60_000) return
    lastErrorAtRef.current = now
    const message = error instanceof Error ? error.message : '提醒检查失败'
    optionsRef.current.onError?.(message)
  }

  useEffect(() => {
    if (!enabled) return
    let stopped = false

    const check = async () => {
      if (stopped || busyRef.current) return
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      busyRef.current = true
      try {
        const now = Date.now()
        for (const event of [...eventsRef.current]) {
          if (stopped) break
          const target = Date.parse(event.targetDate)
          if (!Number.isFinite(target)) continue

          if (target <= now) {
            if (event.repeatRule !== 'none') {
              try {
                const result = await api.expireEvent(event.id)
                if (result.action === 'rolled' && result.event) {
                  advanceClaimedRef.current.delete(event.id)
                  expireNotifiedRef.current.add(event.id)
                  optionsRef.current.onExpired?.(event, true, result.event)
                  optionsRef.current.onRefresh?.()
                }
              } catch (error) {
                reportError(error)
                break
              }
              continue
            }

            // 非重复事件：到期瞬间只提示一次。
            if (expireNotifiedRef.current.has(event.id)) continue
            try {
              const result = await api.expireEvent(event.id)
              const remindedEarly = advanceClaimedRef.current.has(event.id)
              if (result.action === 'marked' || (result.action === 'noop' && remindedEarly)) {
                expireNotifiedRef.current.add(event.id)
                optionsRef.current.onExpired?.(event, false, result.event)
                // 即使服务端已提前写过 remindedAt（noop），也刷新一次列表，让 30s 精度切换的“已结束”分组立即更新。
                optionsRef.current.onRefresh?.()
              } else if (result.action === 'noop') {
                // 页面刷新后，之前已写过 remindedAt 的非重复事件不再重复弹到期通知。
                expireNotifiedRef.current.add(event.id)
              }
            } catch (error) {
              reportError(error)
              break
            }
            continue
          }

          // 未到期：提前提醒条件 reminderEnabled && remindedAt === null && target - now <= lead。
          const leadMs = event.reminderLeadMinutes * 60_000
          if (event.reminderEnabled && event.remindedAt === null && target - now <= leadMs) {
            try {
              const result = await api.remindEvent(event.id)
              if (result.claimed) {
                advanceClaimedRef.current.add(event.id)
                optionsRef.current.onLead?.(result.event ?? event, result.event)
                optionsRef.current.onRefresh?.()
              }
            } catch (error) {
              reportError(error)
              break
            }
          }
        }
      } finally {
        busyRef.current = false
      }
    }

    checkRef.current = check
    const poll = window.setInterval(() => void check(), 30_000)
    const kickoff = window.setTimeout(() => void check(), 600)
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void check()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', onVisibility)

    return () => {
      stopped = true
      window.clearInterval(poll)
      window.clearTimeout(kickoff)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', onVisibility)
      checkRef.current = async () => {}
    }
  }, [enabled])

  // 事件列表变化后短延迟补检一次（例如提醒刚被打开、或跨标签页刷新后）。
  useEffect(() => {
    if (!enabled) return
    const timer = window.setTimeout(() => void checkRef.current(), 300)
    return () => window.clearTimeout(timer)
  }, [events, enabled])

  // 最近到期时刻的精确计时器：即使 30s 轮询还没到，也在 target 后立即检查一次。
  useEffect(() => {
    if (!enabled) return
    const now = Date.now()
    let nearest = Number.POSITIVE_INFINITY
    for (const event of events) {
      const target = Date.parse(event.targetDate)
      if (Number.isFinite(target) && target > now && target < nearest) nearest = target
    }
    if (!Number.isFinite(nearest)) return
    const delay = Math.min(2_147_000_000, Math.max(0, nearest - now) + 80)
    const timer = window.setTimeout(() => void checkRef.current(), delay)
    return () => window.clearTimeout(timer)
  }, [events, enabled])

  /** 可由详情页倒计时到 0 或按钮立即触发一次检查。 */
  return { checkNow: () => void checkRef.current() }
}
