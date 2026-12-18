/**
 * NativeBridge —— 网页版原生能力统一抽象层。
 * 震动 / 通知 / 分享 / 提示音都从这里走：网页版是标准 Web API + 特性检测，
 * 将来 APK 只需在这里注入 Capacitor / Android 实现，页面代码不需要改。
 * 不弹任何权限：通知权限必须由用户点击触发 requestNotificationPermission()。
 */

export type NotificationPermissionState = NotificationPermission | 'unsupported'

const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined'

function hasNotificationApi(): boolean {
  if (!isBrowser || typeof Notification === 'undefined') return false
  // 非安全上下文（http 且非 localhost）下 Notification 可能不可用，直接降级。
  if (window.isSecureContext === false) return false
  return true
}

function hasVibrationApi(): boolean {
  return isBrowser && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'
}

function hasShareApi(): boolean {
  return isBrowser && typeof navigator !== 'undefined' && typeof navigator.share === 'function'
}

function hasAudioApi(): boolean {
  if (!isBrowser) return false
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }
  return typeof (w.AudioContext ?? w.webkitAudioContext) === 'function'
}

export const NativeBridge = {
  capabilities: {
    get notification(): boolean {
      return hasNotificationApi()
    },
    get vibration(): boolean {
      return hasVibrationApi()
    },
    get share(): boolean {
      return hasShareApi()
    },
    get audio(): boolean {
      return hasAudioApi()
    },
  },

  /* ------------------------------ 通知 ------------------------------ */

  getNotificationPermission(): NotificationPermissionState {
    if (!hasNotificationApi()) return 'unsupported'
    return Notification.permission
  },

  /**
   * 请求通知权限。只能在用户点击「开启通知 / 重新检查权限」的事件处理器里调用；
   * 页面加载、useEffect、定时器里都不得调用。
   */
  async requestNotificationPermission(): Promise<NotificationPermissionState> {
    if (!hasNotificationApi()) return 'unsupported'
    try {
      const current: NotificationPermission = Notification.permission
      if (current === 'granted' || current === 'denied') return current
      const result = await Notification.requestPermission()
      return result
    } catch {
      return 'unsupported'
    }
  },

  /** 发送系统通知；未授权或失败时返回 false，由调用方降级为页面内 GlassToaster。 */
  showNotification(title: string, body: string, tag?: string): boolean {
    if (!hasNotificationApi() || Notification.permission !== 'granted') return false
    try {
      const notification = new Notification(title, {
        body,
        tag,
        icon: 'icons/glass.svg',
        badge: 'icons/glass.svg',
      })
      notification.onclick = () => {
        try {
          window.focus()
        } catch {
          // 某些内嵌 WebView 不支持 window.focus，忽略。
        }
        notification.close()
      }
      return true
    } catch {
      return false
    }
  },

  /* ------------------------------ 震动 ------------------------------ */

  /** 标准 Vibration API 降级；iOS Safari 的系统触觉由 @mxerf/tappt 的 useHaptic 负责。 */
  vibrate(pattern: number | number[]): boolean {
    if (!hasVibrationApi()) return false
    try {
      return navigator.vibrate(pattern)
    } catch {
      return false
    }
  },

  /* ------------------------------ 分享 ------------------------------ */

  async share(data: { title?: string; text?: string; url?: string }): Promise<'shared' | 'cancelled' | 'unsupported' | 'failed'> {
    if (!hasShareApi()) return 'unsupported'
    try {
      await navigator.share(data)
      return 'shared'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled'
      return 'failed'
    }
  },

  /* ------------------------------ 提示音 ------------------------------ */

  audio: (() => {
    let context: AudioContext | null = null
    let unlocked = false

    const getContext = (): AudioContext | null => {
      if (!hasAudioApi()) return null
      if (context) return context
      try {
        const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }
        const Ctor = w.AudioContext ?? w.webkitAudioContext
        context = Ctor ? new Ctor() : null
      } catch {
        context = null
      }
      return context
    }

    return {
      get unlocked(): boolean {
        return unlocked
      },
      /** 首次用户交互（pointerdown / keydown）时调用；Safari 必须在手势里 resume。 */
      async unlock(): Promise<boolean> {
        const ctx = getContext()
        if (!ctx) return false
        try {
          if (ctx.state === 'suspended') await ctx.resume()
          unlocked = ctx.state === 'running'
          return unlocked
        } catch {
          return false
        }
      },
      /** 纯 Web Audio 合成提示音，不引外部音频文件；未解锁时返回 false。 */
      playChime(kind: 'lead' | 'expired' | 'rolled' = 'lead'): boolean {
        const ctx = getContext()
        if (!ctx || !unlocked || ctx.state !== 'running') return false
        try {
          const now = ctx.currentTime
          const notes = kind === 'expired' ? [783.99, 659.25, 523.25] : kind === 'rolled' ? [523.25, 783.99, 1046.5] : [880, 1174.66]
          notes.forEach((frequency, index) => {
            const oscillator = ctx.createOscillator()
            const gain = ctx.createGain()
            oscillator.type = kind === 'expired' ? 'triangle' : 'sine'
            oscillator.frequency.setValueAtTime(frequency, now + index * 0.16)
            gain.gain.setValueAtTime(0.0001, now + index * 0.16)
            gain.gain.exponentialRampToValueAtTime(kind === 'expired' ? 0.16 : 0.1, now + index * 0.16 + 0.02)
            gain.gain.exponentialRampToValueAtTime(0.0001, now + index * 0.16 + 0.32)
            oscillator.connect(gain)
            gain.connect(ctx.destination)
            oscillator.start(now + index * 0.16)
            oscillator.stop(now + index * 0.16 + 0.36)
          })
          return true
        } catch {
          return false
        }
      },
    }
  })(),
} as const

export default NativeBridge
