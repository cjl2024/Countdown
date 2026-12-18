/**
 * 多标签页同步：
 * 1) 优先 BroadcastChannel('glasscountdown:events') 广播“事件已变化”；
 * 2) 不可用（或被浏览器限制）时降级到 localStorage 的 storage 事件；
 * 3) 两者都不可用时静默接受不同步 —— 服务端 remindedAt / 滚动结果仍保证不重复写。
 */

export type EventSync = {
  /** 本地完成一次写操作后调用，通知其它标签页刷新。 */
  notifyChange: () => void
  close: () => void
  mode: 'broadcast' | 'storage' | 'none'
}

const CHANNEL_NAME = 'glasscountdown:events'
const STORAGE_KEY = 'glasscountdown:events-changed:v1'

export function createEventSync(onExternalChange: () => void): EventSync {
  if (typeof window === 'undefined') return { notifyChange: () => {}, close: () => {}, mode: 'none' }
  const sourceId = Math.random().toString(36).slice(2) + Date.now().toString(36)

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const channel = new BroadcastChannel(CHANNEL_NAME)
      channel.onmessage = (event) => {
        if (event.data && typeof event.data === 'object' && event.data.sourceId !== sourceId) onExternalChange()
      }
      return {
        mode: 'broadcast',
        notifyChange: () => {
          try {
            channel.postMessage({ type: 'events-changed', sourceId, at: Date.now() })
          } catch {
            // 广播失败时其它标签页仍可通过 30s 轮询与服务端 remindedAt 防重。
          }
        },
        close: () => {
          try {
            channel.close()
          } catch {
            // 忽略。
          }
        },
      }
    } catch {
      // 继续尝试 storage 事件。
    }
  }

  try {
    const listener = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY || !event.newValue) return
      try {
        const data = JSON.parse(event.newValue) as { sourceId?: string }
        if (data.sourceId !== sourceId) onExternalChange()
      } catch {
        // 忽略损坏值。
      }
    }
    window.addEventListener('storage', listener)
    return {
      mode: 'storage',
      notifyChange: () => {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify({ sourceId, at: Date.now() }))
        } catch {
          // localStorage 受限：接受不同步，服务端仍防重。
        }
      },
      close: () => window.removeEventListener('storage', listener),
    }
  } catch {
    return { mode: 'none', notifyChange: () => {}, close: () => {} }
  }
}
