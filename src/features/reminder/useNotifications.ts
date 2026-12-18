import { useCallback, useEffect, useState } from 'react'
import NativeBridge, { type NotificationPermissionState } from '@/native/NativeBridge'

const DISMISSED_KEY = 'glasscountdown:notification-prompt-dismissed:v1'

function readDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISSED_KEY) === '1'
  } catch {
    return false
  }
}

function writeDismissed(): void {
  try {
    localStorage.setItem(DISMISSED_KEY, '1')
  } catch {
    // localStorage 受限时本次会话记住即可。
  }
}

/**
 * useNotifications —— 通知权限状态机。
 * - 首次进入且 permission === 'default' 时 shouldPrompt=true，由 App 用 GlassDialog 解释后再请求；
 * - requestPermission 只会在用户点击「开启通知」的事件处理器里被调用（不得在页面加载时自动调用）；
 * - 用户拒绝后 shouldPrompt=false，不再自动弹窗；设置页保留入口与「已拒绝，请在浏览器设置中开启」文案。
 */
export function useNotifications() {
  const [permission, setPermission] = useState<NotificationPermissionState>(() => NativeBridge.getNotificationPermission())
  const [dismissed, setDismissed] = useState<boolean>(() => readDismissed())

  const refresh = useCallback(() => {
    setPermission(NativeBridge.getNotificationPermission())
  }, [])

  useEffect(() => {
    const onFocus = () => refresh()
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [refresh])

  const dismissPrompt = useCallback(() => {
    writeDismissed()
    setDismissed(true)
  }, [])

  /** 必须在用户点击手势内调用。 */
  const requestPermission = useCallback(async (): Promise<NotificationPermissionState> => {
    const result = await NativeBridge.requestNotificationPermission()
    setPermission(result)
    if (result !== 'default') {
      writeDismissed()
      setDismissed(true)
    }
    return result
  }, [])

  const supported = permission !== 'unsupported'
  const shouldPrompt = supported && permission === 'default' && !dismissed

  return { permission, supported, dismissed, shouldPrompt, requestPermission, dismissPrompt, refresh }
}

export type NotificationsApi = ReturnType<typeof useNotifications>
