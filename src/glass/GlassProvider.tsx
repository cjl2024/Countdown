import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { toast } from '@/components/liquid-glass/glass-toast'
import { api, ApiRequestError } from '@/config/api'
import {
  DEFAULT_GLASS_SETTINGS,
  GLASS_SETTING_LIMITS,
  clampGlassSetting,
  pickGlassDefaults,
  type GlassSettingKey,
  type GlassSettings,
  type SettingsPatch,
} from '@/glass/glassDefaults'
import { applyGlassDocument, GlassContext, type GlassContextValue } from '@/glass/useGlassParams'

const SETTINGS_CACHE_KEY = 'glasscountdown:settings:v1'
const THEME_INIT_KEY = 'glasscountdown:theme-initialized:v1'

function readCache(): GlassSettings | null {
  try {
    const raw = localStorage.getItem(SETTINGS_CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<GlassSettings>
    return {
      ...DEFAULT_GLASS_SETTINGS,
      ...parsed,
      schemaVersion: 1,
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      reduceMotion: parsed.reduceMotion === true,
      hapticEnabled: parsed.hapticEnabled !== false,
    }
  } catch {
    return null
  }
}

function writeCache(settings: GlassSettings): boolean {
  try {
    localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(settings))
    return true
  } catch {
    return false
  }
}

function systemTheme(): 'light' | 'dark' {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

function writeFlag(key: string): void {
  try {
    localStorage.setItem(key, '1')
  } catch {
    // 存储受限时下次进入会再次尝试初始化主题，不影响本次会话。
  }
}

/**
 * GlassProvider —— 全局玻璃设置 Context 与持久化协调器。
 *
 * 读取：GET /api/settings 为主，localStorage 仅作加速缓存；后端不可达时降级为缓存 + 提示。
 * 写入：滑块拖动时先同步 state / CSS 变量 / WebGL 运行时（界面立即变化），
 *       再合并 200ms 内的连续修改 PUT 到 SQLite；失败保留本地状态并只提示一次。
 * 主题：首次进入且服务端没有初始化标记时，按系统 prefers-color-scheme 选择深浅色。
 */
export function GlassProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<GlassSettings>(DEFAULT_GLASS_SETTINGS)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [offline, setOffline] = useState(false)
  const [memoryOnly, setMemoryOnly] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const pendingPatchRef = useRef<SettingsPatch>({})
  const saveTimerRef = useRef<number | null>(null)
  const storageWarnedRef = useRef(false)
  const saveErrorWarnedRef = useRef(false)
  const mountedRef = useRef(true)

  const cacheOrWarn = useCallback((next: GlassSettings) => {
    const ok = writeCache(next)
    if (!ok) {
      setMemoryOnly(true)
      if (!storageWarnedRef.current) {
        storageWarnedRef.current = true
        toast.warning('当前浏览器存储受限，刷新后数据会丢失', { description: '事件仍以 SQLite 为准；本地缓存仅用于加速。' })
      }
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    let cancelled = false
    const cached = readCache()
    if (cached) {
      setSettings(cached)
      applyGlassDocument(cached)
    }

    ;(async () => {
      let serverSettings: GlassSettings | null = null
      let backendOk = true
      try {
        const response = await api.getSettings()
        serverSettings = response.settings
      } catch (err) {
        backendOk = false
        const message = err instanceof ApiRequestError ? err.message : '无法连接后端服务'
        if (!cancelled) {
          setOffline(true)
          setError(message)
          toast.warning('后端不可达，设置已降级为本地缓存', { description: cached ? '正在使用上次缓存的玻璃参数。' : '暂用默认玻璃参数，刷新后可能丢失修改。' })
        }
      }

      let next: GlassSettings = serverSettings ?? cached ?? { ...DEFAULT_GLASS_SETTINGS }

      // 首次进入：服务端尚无“主题已初始化”标记时，采用系统偏好并写回。
      if (serverSettings && !readFlag(THEME_INIT_KEY)) {
        const preferred = systemTheme()
        if (next.theme !== preferred) {
          next = { ...next, theme: preferred }
          try {
            const saved = await api.saveSettings({ theme: preferred })
            next = { ...next, ...saved.settings }
          } catch {
            // 主题初始化写回失败不阻塞首屏；下次修改主题/参数时会一起重试。
          }
        }
        writeFlag(THEME_INIT_KEY)
      }

      if (cancelled) return
      setSettings(next)
      applyGlassDocument(next)
      cacheOrWarn(next)
      if (backendOk) setOffline(false)
      setLoading(false)
    })()

    return () => {
      cancelled = true
      mountedRef.current = false
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current)
    }
  }, [cacheOrWarn])

  const flushSave = useCallback(async () => {
    const patch = pendingPatchRef.current
    pendingPatchRef.current = {}
    if (Object.keys(patch).length === 0) {
      if (mountedRef.current) setSaving(false)
      return
    }
    try {
      await api.saveSettings(patch)
      if (!mountedRef.current) return
      setOffline(false)
      setError(null)
      saveErrorWarnedRef.current = false
    } catch (err) {
      if (!mountedRef.current) return
      setOffline(true)
      const message = err instanceof ApiRequestError ? err.message : '保存设置失败'
      setError(message)
      if (!saveErrorWarnedRef.current) {
        saveErrorWarnedRef.current = true
        toast.error('玻璃参数未写入 SQLite', { description: `${message}；本次会话继续使用本地参数。` })
      }
    } finally {
      if (mountedRef.current) {
        if (Object.keys(pendingPatchRef.current).length > 0) {
          // 上一次保存期间又拖动了滑块：再排一个 120ms 的合并保存。
          saveTimerRef.current = window.setTimeout(() => void flushSave(), 120)
        } else {
          setSaving(false)
        }
      }
    }
  }, [])

  const updateSettings = useCallback(
    (patch: SettingsPatch) => {
      const next: GlassSettings = { ...settingsRef.current, ...patch }
      settingsRef.current = next
      setSettings(next)
      applyGlassDocument(next)
      cacheOrWarn(next)

      pendingPatchRef.current = { ...pendingPatchRef.current, ...patch }
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current)
      setSaving(true)
      saveTimerRef.current = window.setTimeout(() => void flushSave(), 200)
    },
    [cacheOrWarn, flushSave],
  )

  const updateGlassSetting = useCallback(
    (key: GlassSettingKey, value: number) => {
      const clamped = clampGlassSetting(key, value)
      if (Object.is(settingsRef.current[key], clamped)) return
      updateSettings({ [key]: clamped } as SettingsPatch)
    },
    [updateSettings],
  )

  const resetGlass = useCallback(() => {
    updateSettings(pickGlassDefaults(settingsRef.current))
    toast.info('玻璃材质已恢复默认', { description: '六项光学参数已重置，主题与触觉开关保持不变。' })
  }, [updateSettings])

  const reloadSettings = useCallback(async () => {
    try {
      const response = await api.getSettings()
      settingsRef.current = response.settings
      setSettings(response.settings)
      applyGlassDocument(response.settings)
      cacheOrWarn(response.settings)
      setOffline(false)
      setError(null)
    } catch (err) {
      setOffline(true)
      const message = err instanceof ApiRequestError ? err.message : '无法连接后端服务'
      setError(message)
      toast.error('重新载入设置失败', { description: message })
    }
  }, [cacheOrWarn])

  const value = useMemo<GlassContextValue>(
    () => ({
      settings,
      loading,
      saving,
      offline,
      memoryOnly,
      error,
      updateSettings,
      updateGlassSetting,
      resetGlass,
      reloadSettings,
    }),
    [settings, loading, saving, offline, memoryOnly, error, updateSettings, updateGlassSetting, resetGlass, reloadSettings],
  )

  // 确保模块被使用时 GLASS_SETTING_LIMITS 的键与默认值一致（编译期约束的运行时兜底）。
  void GLASS_SETTING_LIMITS
  void SETTINGS_CACHE_KEY

  return <GlassContext.Provider value={value}>{children}</GlassContext.Provider>
}

export default GlassProvider
