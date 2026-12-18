import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { BottomNav, type NavKey } from '@/components/BottomNav'
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from '@/components/liquid-glass/glass-dialog'
import { GlassToaster, toast } from '@/components/liquid-glass/glass-toast'
import { api, ApiRequestError } from '@/config/api'
import { EventFormDialog, type EventFormResult } from '@/features/countdown/EventFormDialog'
import { createEventSync, type EventSync } from '@/features/countdown/eventSync'
import { BackgroundGlow } from '@/features/effects/BackgroundGlow'
import { useNotifications } from '@/features/reminder/useNotifications'
import { useReminderScheduler } from '@/features/reminder/reminderScheduler'
import { useHaptic } from '@/features/haptic/useHaptic'
import { GlassProvider } from '@/glass/GlassProvider'
import { useEffectiveReducedMotion } from '@/glass/useEffectiveReducedMotion'
import { useGlassParams } from '@/glass/useGlassParams'
import { formatDateTime, formatLeadMinutes } from '@/lib/format'
import NativeBridge from '@/native/NativeBridge'
import { CalendarView } from '@/pages/CalendarView'
import { CountdownDetail } from '@/pages/CountdownDetail'
import { CountdownList } from '@/pages/CountdownList'
import { SettingsPage } from '@/pages/SettingsPage'
import type { CountdownEvent, EventInput } from '@/shared/types'

type RouteView = NavKey | 'detail'
type Route = { view: RouteView; id?: string; key: string }

const EVENTS_CACHE_KEY = 'glasscountdown:events-cache:v1'
const BASE_TITLE = 'GlassCountdown · 液态玻璃倒数日'

function parseHash(): Route {
  const raw = window.location.hash.replace(/^#\/?/, '')
  const [head, ...rest] = raw.split('/')
  if (head === 'event' && rest.length > 0) {
    const id = decodeURIComponent(rest.join('/'))
    return { view: 'detail', id, key: `event/${id}` }
  }
  if (head === 'calendar' || head === 'settings' || head === 'countdown') {
    return { view: head, key: head }
  }
  return { view: 'countdown', key: 'countdown' }
}

function navigateTo(path: string) {
  const next = path.startsWith('#') ? path : `#${path}`
  if (window.location.hash !== next) window.location.hash = next
}

function readEventsCache(): CountdownEvent[] {
  try {
    const raw = localStorage.getItem(EVENTS_CACHE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? (parsed as CountdownEvent[]).filter((item) => item && typeof item.id === 'string') : []
  } catch {
    return []
  }
}

function writeEventsCache(events: CountdownEvent[]): boolean {
  try {
    localStorage.setItem(EVENTS_CACHE_KEY, JSON.stringify(events))
    return true
  } catch {
    return false
  }
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiRequestError) return error.message
  if (error instanceof Error && error.message) return error.message
  return fallback
}

/**
 * AppShell —— 页面路由、事件状态、提醒投递与首次通知权限引导。
 * 路由使用 hash（#/countdown、#/calendar、#/settings、#/event/:id），静态托管无需服务端重写；
 * 事件 CRUD 采用乐观更新，失败回滚并 Toast；后端不可达时降级为 localStorage 只读缓存。
 */
function AppShell() {
  const { offline: settingsOffline, memoryOnly } = useGlassParams()
  const reduced = useEffectiveReducedMotion()
  const notifications = useNotifications()
  const haptic = useHaptic()

  const [route, setRoute] = useState<Route>(() => parseHash())
  const [events, setEvents] = useState<CountdownEvent[]>([])
  const [eventsLoading, setEventsLoading] = useState(true)
  const [eventsOffline, setEventsOffline] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [formEvent, setFormEvent] = useState<CountdownEvent | null>(null)
  const [formDate, setFormDate] = useState<string | undefined>(undefined)
  const [flash, setFlash] = useState<{ id: string; kind: 'expired' | 'rolled' } | null>(null)

  const eventsRef = useRef(events)
  eventsRef.current = events
  const syncRef = useRef<EventSync | null>(null)
  const storageWarnedRef = useRef(false)
  const flashTimerRef = useRef<number | null>(null)
  const titleBlinkRef = useRef<{ timer: number | null; stop: (() => void) | null }>({ timer: null, stop: null })

  /* ------------------------------ 路由 ------------------------------ */

  useEffect(() => {
    if (!window.location.hash || window.location.hash === '#' || window.location.hash === '#/') {
      window.history.replaceState(null, '', '#/countdown')
    }
    setRoute(parseHash())
    const onHash = () => setRoute(parseHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  /* ------------------------------ 事件加载与缓存 ------------------------------ */

  const persistCache = useCallback((list: CountdownEvent[]) => {
    const ok = writeEventsCache(list)
    if (!ok && !storageWarnedRef.current) {
      storageWarnedRef.current = true
      toast.warning('当前浏览器存储受限，刷新后数据会丢失', { description: '事件仍以 SQLite 为主存储。' })
    }
  }, [])

  const loadEvents = useCallback(async (silent = false) => {
    if (!silent) setEventsLoading(true)
    try {
      const response = await api.listEvents()
      eventsRef.current = response.events
      setEvents(response.events)
      setEventsOffline(false)
      persistCache(response.events)
    } catch (error) {
      const message = errorMessage(error, '无法连接后端服务')
      setEventsOffline(true)
      if (!silent) {
        if (eventsRef.current.length === 0) {
          const cached = readEventsCache()
          eventsRef.current = cached
          setEvents(cached)
          toast.warning(cached.length > 0 ? '后端不可达，已载入本地只读缓存事件' : '后端不可达，无法加载事件', {
            description: cached.length > 0 ? '当前只能查看缓存；恢复服务后可继续编辑。' : message,
          })
        } else {
          toast.warning('刷新事件失败', { description: message })
        }
      }
    } finally {
      if (!silent) setEventsLoading(false)
    }
  }, [persistCache])

  useEffect(() => {
    void loadEvents(false)
  }, [loadEvents])

  /* ------------------------------ 多标签页同步 ------------------------------ */

  useEffect(() => {
    const sync = createEventSync(() => {
      void loadEvents(true)
    })
    syncRef.current = sync
    return () => {
      sync.close()
      syncRef.current = null
    }
  }, [loadEvents])

  /* ------------------------------ 提醒投递 ------------------------------ */

  const stopTitleBlink = useCallback(() => {
    const current = titleBlinkRef.current
    if (current.timer !== null) window.clearInterval(current.timer)
    current.timer = null
    current.stop = null
    document.title = BASE_TITLE
  }, [])

  const flashTitle = useCallback((message: string) => {
    stopTitleBlink()
    let tick = 0
    const timer = window.setInterval(() => {
      tick += 1
      document.title = tick % 2 === 1 ? `● ${message} · GlassCountdown` : BASE_TITLE
      if (tick >= 24) {
        window.clearInterval(timer)
        titleBlinkRef.current = { timer: null, stop: null }
        document.title = BASE_TITLE
      }
    }, 900)
    titleBlinkRef.current = { timer, stop: stopTitleBlink }
    // 用户回到页面 / 标签页可见时停止闪烁并恢复标题。
    window.setTimeout(() => {
      if (document.visibilityState === 'visible' && document.hasFocus()) stopTitleBlink()
    }, 1200)
  }, [stopTitleBlink])

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && document.hasFocus()) stopTitleBlink()
    }
    window.addEventListener('focus', stopTitleBlink)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('focus', stopTitleBlink)
      document.removeEventListener('visibilitychange', onVisible)
      stopTitleBlink()
    }
  }, [stopTitleBlink])

  const deliverReminder = useCallback(
    (event: CountdownEvent, kind: 'lead' | 'expired', rolled: boolean, updated: CountdownEvent | null) => {
      const audioUnlocked = NativeBridge.audio.unlocked
      let title: string
      let body: string
      if (kind === 'lead') {
        const remainingMinutes = Math.max(1, Math.ceil((Date.parse(event.targetDate) - Date.now()) / 60_000))
        title = `「${event.title}」即将到来`
        body = `还有约 ${formatLeadMinutes(remainingMinutes)}（目标：${formatDateTime(event.targetDate)}）。`
      } else if (rolled && updated) {
        title = `「${event.title}」已到期，已进入下一周期`
        body = `原定 ${formatDateTime(event.targetDate)}；下次到期：${formatDateTime(updated.targetDate)}。`
      } else {
        title = `「${event.title}」已到期`
        body = `目标时间 ${formatDateTime(event.targetDate)} 已到达。`
      }
      if (!audioUnlocked) body += ' 点击页面后启用提示音。'

      const shown = NativeBridge.showNotification(title, body, `glass-${event.id}-${kind}`)
      if (!shown) {
        // 权限被拒、未授权或非安全上下文：降级为页面内 GlassToaster + 标题闪烁。
        toast.info(title, { description: body, duration: 9000 })
        flashTitle(title)
      }
      NativeBridge.audio.playChime(kind === 'lead' ? 'lead' : rolled ? 'rolled' : 'expired')

      if (kind === 'expired') {
        if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current)
        setFlash({ id: event.id, kind: rolled ? 'rolled' : 'expired' })
        flashTimerRef.current = window.setTimeout(() => setFlash(null), 2400)
      }
    },
    [flashTitle],
  )

  const schedulerOptions = useMemo(
    () => ({
      onLead: (event: CountdownEvent, updated: CountdownEvent | null) => {
        deliverReminder(event, 'lead', false, updated)
      },
      onExpired: (event: CountdownEvent, rolled: boolean, updated: CountdownEvent | null) => {
        deliverReminder(event, 'expired', rolled, updated)
      },
      onRefresh: () => {
        void loadEvents(true)
        // 告诉其它标签页：提醒状态 / 重复滚动已变，请重新拉取。
        syncRef.current?.notifyChange()
      },
      onError: (message: string) => {
        toast.warning('提醒检查失败', { description: message })
      },
    }),
    [deliverReminder, loadEvents],
  )

  const { checkNow } = useReminderScheduler(events, schedulerOptions, true)

  useEffect(() => {
    return () => {
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current)
      if (titleBlinkRef.current.timer !== null) window.clearInterval(titleBlinkRef.current.timer)
    }
  }, [])

  /* ------------------------------ 首次用户交互解锁提示音 ------------------------------ */

  useEffect(() => {
    const unlock = () => {
      void NativeBridge.audio.unlock()
    }
    window.addEventListener('pointerdown', unlock, { passive: true })
    window.addEventListener('keydown', unlock)
    return () => {
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
    }
  }, [])

  /* ------------------------------ CRUD（乐观更新） ------------------------------ */

  const broadcast = () => syncRef.current?.notifyChange()

  const handleSaveEvent = useCallback(async (input: EventInput, id: string | null): Promise<EventFormResult> => {
    if (eventsOffline || settingsOffline) {
      return { ok: false, error: '后端不可达，当前为本地只读缓存，暂时无法保存。请先恢复 Node 服务。' }
    }
    const previous = eventsRef.current

    if (id) {
      const existing = previous.find((event) => event.id === id)
      if (!existing) return { ok: false, error: '这条倒数日已不存在，可能已在其它标签页被删除。' }
      const optimistic: CountdownEvent = { ...existing, ...input }
      const optimisticList = previous.map((event) => (event.id === id ? optimistic : event))
      eventsRef.current = optimisticList
      setEvents(optimisticList)
      persistCache(optimisticList)
      try {
        const response = await api.updateEvent(id, input)
        const savedList = eventsRef.current.map((event) => (event.id === id ? response.event : event))
        eventsRef.current = savedList
        setEvents(savedList)
        persistCache(savedList)
        broadcast()
        setEventsOffline(false)
        toast.success('已保存修改', { description: response.event.title })
        return { ok: true }
      } catch (error) {
        // 回滚到修改前内容，保留其它事件的最新状态。
        const rolledBack = eventsRef.current.map((event) => {
          if (event.id !== id) return event
          return previous.find((item) => item.id === id) ?? event
        })
        eventsRef.current = rolledBack
        setEvents(rolledBack)
        persistCache(rolledBack)
        const responseError = error as ApiRequestError
        const message = errorMessage(error, '保存失败')
        setEventsOffline(responseError instanceof ApiRequestError && responseError.status === 0)
        toast.error('保存失败，已恢复原内容', { description: message })
        return { ok: false, error: message, fields: responseError instanceof ApiRequestError ? responseError.fields : undefined }
      }
    }

    const tempId = `temp-${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Date.now()}`
    const optimistic: CountdownEvent = {
      ...input,
      id: tempId,
      remindedAt: null,
      createdAt: new Date().toISOString(),
    }
    const optimisticList = [optimistic, ...previous]
    eventsRef.current = optimisticList
    setEvents(optimisticList)
    persistCache(optimisticList)
    try {
      const response = await api.createEvent(input)
      const savedList = eventsRef.current.map((event) => (event.id === tempId ? response.event : event))
      eventsRef.current = savedList
      setEvents(savedList)
      persistCache(savedList)
      broadcast()
      setEventsOffline(false)
      toast.success('倒数日已创建', { description: response.event.title })
      return { ok: true }
    } catch (error) {
      const rolledBack = eventsRef.current.filter((event) => event.id !== tempId)
      eventsRef.current = rolledBack
      setEvents(rolledBack)
      persistCache(rolledBack)
      const responseError = error as ApiRequestError
      const message = errorMessage(error, '创建失败')
      setEventsOffline(responseError instanceof ApiRequestError && responseError.status === 0)
      toast.error('创建失败，已撤销', { description: message })
      return { ok: false, error: message, fields: responseError instanceof ApiRequestError ? responseError.fields : undefined }
    }
  }, [eventsOffline, settingsOffline, persistCache])

  const handleDeleteEvent = useCallback((event: CountdownEvent) => {
    if (eventsOffline || settingsOffline) {
      toast.error('后端不可达，当前为只读缓存，无法删除')
      return
    }
    const previous = eventsRef.current
    const optimisticList = previous.filter((item) => item.id !== event.id)
    eventsRef.current = optimisticList
    setEvents(optimisticList)
    persistCache(optimisticList)
    navigateTo('/countdown')
    void (async () => {
      try {
        await api.deleteEvent(event.id)
        broadcast()
        toast.success('已删除倒数日', { description: event.title })
      } catch (error) {
        const restored = [event, ...eventsRef.current.filter((item) => item.id !== event.id)]
        eventsRef.current = restored
        setEvents(restored)
        persistCache(restored)
        toast.error('删除失败，已恢复事件', { description: errorMessage(error, '删除失败') })
      }
    })()
  }, [eventsOffline, settingsOffline, persistCache])

  const handleEventsImported = useCallback((list: CountdownEvent[]) => {
    eventsRef.current = list
    setEvents(list)
    setEventsOffline(false)
    persistCache(list)
    broadcast()
  }, [persistCache])

  const refreshEvents = useCallback(async () => {
    await loadEvents(true)
    broadcast()
  }, [loadEvents])

  /* ------------------------------ 导航与弹窗 ------------------------------ */

  const goNav = (key: NavKey) => navigateTo(`/${key}`)
  const openCreate = (dateKey?: string) => {
    setFormEvent(null)
    setFormDate(dateKey)
    setFormOpen(true)
  }
  const openEdit = (event: CountdownEvent) => {
    setFormEvent(event)
    setFormDate(undefined)
    setFormOpen(true)
  }
  const closeForm = () => setFormOpen(false)

  const detailEvent = route.view === 'detail' && route.id ? events.find((event) => event.id === route.id) ?? null : null
  const navActive: NavKey = route.view === 'detail' ? 'countdown' : route.view
  const offline = eventsOffline || settingsOffline

  const enableNotificationsFromClick = async () => {
    haptic.impact('light')
    const result = await notifications.requestPermission()
    if (result === 'granted') {
      toast.success('通知已开启', { description: '提醒触发时会显示系统通知，并合成提示音。' })
    } else if (result === 'denied') {
      toast.warning('通知权限已被拒绝', { description: '之后不再自动弹窗；可在设置页查看状态。提醒降级为页面内 Toast + 标题闪烁。' })
    } else if (result === 'unsupported') {
      toast.warning('当前环境不支持系统通知', { description: '提醒降级为页面内 Toast + 标题闪烁。' })
    }
  }

  return (
    <>
      <BackgroundGlow />

      <main className="app-shell">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={route.key}
            className="page-fade"
            initial={{ opacity: 0, y: reduced ? 0 : 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: reduced ? 0 : -8 }}
            transition={{ duration: reduced ? 0.1 : 0.2, ease: [0.2, 0.8, 0.2, 1] }}
          >
            {route.view === 'countdown' && (
              <CountdownList
                events={events}
                loading={eventsLoading}
                offline={eventsOffline}
                onOpen={(event) => navigateTo(`/event/${encodeURIComponent(event.id)}`)}
                onCreate={() => openCreate()}
              />
            )}

            {route.view === 'calendar' && (
              <CalendarView
                events={events}
                loading={eventsLoading}
                onOpen={(event) => navigateTo(`/event/${encodeURIComponent(event.id)}`)}
                onCreateAtDate={(dateKey) => openCreate(dateKey)}
              />
            )}

            {route.view === 'settings' && (
              <SettingsPage
                events={events}
                offline={offline}
                memoryOnly={memoryOnly}
                notifications={notifications}
                onEventsImported={handleEventsImported}
                onRefreshEvents={refreshEvents}
              />
            )}

            {route.view === 'detail' && (
              <CountdownDetail
                event={detailEvent}
                loading={eventsLoading}
                onBack={() => navigateTo('/countdown')}
                onEdit={openEdit}
                onDelete={handleDeleteEvent}
                onExpiredTick={checkNow}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      <BottomNav active={navActive} onNavigate={goNav} />

      {/* 到期瞬间的更强视觉特效：屏幕边缘的珊瑚色脉冲，仅 2.4s，不阻断交互。 */}
      <AnimatePresence>
        {flash && (
          <motion.div
            key={`${flash.id}-${flash.kind}`}
            className={`expired-flash ${flash.kind === 'rolled' ? 'expired-flash--rolled' : ''}`}
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduced ? 0.1 : 0.3 }}
          />
        )}
      </AnimatePresence>

      <EventFormDialog
        open={formOpen}
        event={formEvent}
        initialDate={formDate}
        onClose={closeForm}
        onSubmit={handleSaveEvent}
      />

      {/* 首次进入：先解释再让用户点击「开启通知」，绝不在页面加载时自动调用 requestPermission。 */}
      <GlassDialog
        open={notifications.shouldPrompt}
        onOpenChange={(open) => {
          if (!open) notifications.dismissPrompt()
        }}
      >
        <GlassDialogContent className="dialog-pane dialog-pane--narrow" tint={0.82}>
          <GlassDialogTitle className="dialog-title">开启到期提醒？</GlassDialogTitle>
          <GlassDialogDescription>
            GlassCountdown 只在页面保持打开时可靠提醒；页面重新可见时会立即补检。
            通知权限只会在你点击「开启通知」后请求；拒绝后不再自动弹窗，可在设置页重新开启。提醒降级为页面内 Toast + 标题闪烁。
          </GlassDialogDescription>
          <GlassDialogFooter>
            <GlassDialogClose
              onClick={() => {
                haptic.impact('light')
                notifications.dismissPrompt()
              }}
            >
              暂不开启
            </GlassDialogClose>
            <GlassDialogClose
              variant="solid"
              className="dialog-submit"
              onClick={() => {
                void enableNotificationsFromClick()
              }}
            >
              开启通知
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>

      <GlassToaster
        side="top"
        align="center"
        offset={16}
        title="提醒"
        labels={{ less: '收起', clear: '清空' }}
        aria-label="提醒与操作通知"
      />
    </>
  )
}

export default function App() {
  return (
    <GlassProvider>
      <AppShell />
    </GlassProvider>
  )
}
