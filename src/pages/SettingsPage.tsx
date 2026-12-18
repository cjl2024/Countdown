import { useRef, useState } from 'react'
import { GlassCard, GlassTabs, type GlassTabOption } from '@/components/liquid-glass'
import { RangeSlider } from '@/components/liquid-glass/controls/RangeSlider'
import { Switch } from '@/components/liquid-glass/controls/Switch'
import { toast } from '@/components/liquid-glass/glass-toast'
import { HapticButton } from '@/components/HapticButton'
import { BellIcon, DownloadIcon, InfoIcon, UploadIcon } from '@/components/icons'
import { useHaptic, useHapticGroup } from '@/features/haptic/useHaptic'
import type { NotificationsApi } from '@/features/reminder/useNotifications'
import { useGlassParams } from '@/glass/useGlassParams'
import { GLASS_SLIDERS } from '@/glass/glassDefaults'
import { api, ApiRequestError } from '@/config/api'
import NativeBridge from '@/native/NativeBridge'
import type { CountdownEvent, ExportResponse, ImportEventInput } from '@/shared/types'

export type SettingsPageProps = {
  events: CountdownEvent[]
  offline: boolean
  memoryOnly: boolean
  notifications: NotificationsApi
  /** 导入成功后把服务端返回的完整列表交给 App。 */
  onEventsImported: (events: CountdownEvent[]) => void
  onRefreshEvents: () => Promise<void> | void
}

type ThemeTab = 'light' | 'dark'

const THEME_OPTIONS: readonly GlassTabOption<ThemeTab>[] = [
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
]

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * SettingsPage —— 设置页。
 * 「玻璃材质」六个滑块直接写 GlassProvider：拖动时 CSS 变量与 WebGL 运行时同时更新，
 * 所有 GlassButton / GlassCard / 底部导航 / 对话框即时改变折射感，不需要刷新页面。
 * 其余分组：外观与交互（主题、减弱动效、触觉）、通知、数据导入导出。
 */
export function SettingsPage({ events, offline, memoryOnly, notifications, onEventsImported, onRefreshEvents }: SettingsPageProps) {
  const { settings, saving, updateSettings, updateGlassSetting, resetGlass, reloadSettings } = useGlassParams()
  const haptic = useHaptic()
  const themeRef = useHapticGroup<HTMLDivElement>()
  const [importing, setImporting] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const perfRef = useRef({ active: false, frames: 0, start: 0, measured: false })

  /** 性能基线：拖动滑块期间采样；低于 50fps 自动把 blurRadius 降到 12px 并提示。 */
  const watchFrameRate = () => {
    if (perfRef.current.active || perfRef.current.measured) return
    if (typeof requestAnimationFrame !== 'function') return
    perfRef.current.active = true
    perfRef.current.frames = 0
    perfRef.current.start = performance.now()
    const step = () => {
      perfRef.current.frames += 1
      const elapsed = performance.now() - perfRef.current.start
      if (elapsed < 700) {
        requestAnimationFrame(step)
        return
      }
      const fps = (perfRef.current.frames * 1000) / elapsed
      perfRef.current.active = false
      perfRef.current.measured = true
      if (fps < 50 && settingsRef.current.blurRadius > 12) {
        updateGlassSetting('blurRadius', 12)
        toast.warning('检测到帧率低于 50fps，已自动把模糊半径降到 12px', { description: '如果仍不流畅，可继续降低色散或折射率。' })
      }
    }
    requestAnimationFrame(step)
  }

  const handleSlider = (key: (typeof GLASS_SLIDERS)[number]['key'], value: number) => {
    updateGlassSetting(key, value)
    watchFrameRate()
  }

  const handleThemeChange = (theme: ThemeTab) => {
    haptic.selection()
    updateSettings({ theme })
  }

  const requestNotificationsFromClick = async () => {
    haptic.impact('light')
    const result = await notifications.requestPermission()
    if (result === 'granted') {
      toast.success('通知已开启', { description: '提醒触发时会显示系统通知，并合成提示音。' })
    } else if (result === 'denied') {
      toast.warning('通知权限已被拒绝', { description: '请在浏览器设置中重新允许通知；页面内提醒仍会显示。' })
    } else if (result === 'unsupported') {
      toast.warning('当前环境不支持系统通知', { description: '提醒会降级为页面内 Toast + 标题闪烁。' })
    }
  }

  const recheckPermission = () => {
    haptic.impact('light')
    notifications.refresh()
    window.setTimeout(() => {
      const current = NativeBridge.getNotificationPermission()
      if (current === 'granted') toast.success('通知权限已开启')
      else if (current === 'denied') toast.info('仍未获得通知权限', { description: '已拒绝，请在浏览器设置中开启。' })
      else toast.info('通知权限仍未开启', { description: '可以再次点击「开启通知」并选择允许。' })
    }, 120)
  }

  const sendTestNotification = async () => {
    haptic.impact('light')
    const unlocked = await NativeBridge.audio.unlock()
    NativeBridge.audio.playChime('lead')
    const shown = NativeBridge.showNotification('GlassCountdown · 测试通知', '通知与提示音工作正常。', 'glass-test')
    toast.success(shown ? '测试通知已发送' : '已触发页面内测试提醒', {
      description: unlocked ? '提示音已播放。' : '提示音尚未解锁：请先点击页面后再试。',
    })
  }

  const handleExport = async () => {
    haptic.impact('light')
    let payload: ExportResponse
    try {
      payload = await api.exportEvents()
      toast.success('已导出 JSON', { description: `共 ${payload.events.length} 条倒数日。` })
    } catch {
      // 后端不可达时允许从只读缓存导出，保证用户仍能备份当前看到的数据。
      payload = {
        app: 'com.glasscountdown',
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        events,
      }
      toast.warning('后端不可达，已从本地缓存导出', { description: `共 ${events.length} 条倒数日；未包含尚未同步的更改。` })
    }
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')
    downloadJson(`glasscountdown-${stamp}.json`, payload)
  }

  const handleImportFile = async (file: File) => {
    if (offline) {
      toast.error('后端不可达，当前为只读缓存', { description: '恢复服务后再导入 JSON。' })
      return
    }
    setImporting(true)
    try {
      const text = await file.text()
      let parsed: unknown
      try {
        parsed = JSON.parse(text)
      } catch {
        toast.error('导入失败：文件不是合法 JSON')
        return
      }
      const rawEvents = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { events?: unknown }).events)
          ? (parsed as { events: unknown[] }).events
          : null
      if (!rawEvents) {
        toast.error('导入失败：缺少 events 数组')
        return
      }
      haptic.impact('light')
      const response = await api.importEvents(rawEvents as ImportEventInput[])
      onEventsImported(response.events)
      toast.success(`已导入 ${response.imported} 条倒数日`, {
        description: response.skipped > 0 ? `跳过 ${response.skipped} 条（重复 id 或字段无效）。` : '合并导入完成。',
      })
    } catch (error) {
      const message = error instanceof ApiRequestError ? error.message : '导入失败'
      toast.error('导入失败', { description: message })
    } finally {
      setImporting(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const permission = notifications.permission
  const permissionDot = permission === 'granted' ? 'status-dot' : permission === 'default' ? 'status-dot status-dot--warn' : 'status-dot status-dot--danger'
  const permissionText =
    permission === 'granted'
      ? '已允许：提醒会发送系统通知、合成提示音，并显示页面内 Toast。'
      : permission === 'denied'
        ? '已拒绝，请在浏览器设置中开启。页面内提醒仍会显示，并伴随标题闪烁。'
        : permission === 'default'
          ? '尚未授权：点击下方按钮后才会请求权限，不会在页面加载时自动弹窗。'
          : '当前浏览器不支持通知（或不是安全上下文），提醒会降级为页面内 Toast + 标题闪烁。'

  return (
    <div className="page page-fade">
      <header className="page-header">
        <div className="page-header__text">
          <h1 className="app-title">设置</h1>
          <p className="app-subtitle">调节玻璃光学、主题、提醒与数据</p>
        </div>
        {saving && <span className="status-line" role="status"><span className="status-dot status-dot--warn" />正在保存到 SQLite…</span>}
      </header>

      {(offline || memoryOnly) && (
        <div className="inline-notice" role="status">
          <InfoIcon width={16} height={16} aria-hidden="true" />
          <span>
            {offline ? '后端不可达：设置保存在本地缓存，刷新后可能丢失；导入功能已禁用。' : ''}
            {offline && memoryOnly ? ' ' : ''}
            {memoryOnly ? '当前浏览器存储受限，刷新后数据会丢失。' : ''}
          </span>
        </div>
      )}

      <div className="settings-layout">
        <div className="settings-col">
          <GlassCard className="settings-card">
            <div className="settings-card__head">
              <div className="settings-card__titles">
                <h2 className="section-title">玻璃材质</h2>
                <p className="section-caption">拖动即改变按钮、卡片、导航与对话框的 WebGL 折射，自动保存到 SQLite。</p>
              </div>
              <HapticButton size="sm" onClick={resetGlass}>恢复默认</HapticButton>
            </div>

            <div className="slider-stack">
              {GLASS_SLIDERS.map((meta) => (
                <div className="slider-row" key={meta.key}>
                  <RangeSlider
                    label={`${meta.label}${meta.unit ? `（${meta.unit}）` : ''}`}
                    value={settings[meta.key]}
                    onChange={(value) => handleSlider(meta.key, value)}
                    min={meta.min}
                    max={meta.max}
                    step={meta.step}
                    color="#6c5ce7"
                    theme={settings.theme}
                    size="md"
                    showValue
                  />
                  <p className="field-hint">{meta.description}</p>
                </div>
              ))}
            </div>

            <p className="field-hint">
              数值范围：折射率 1.1–1.8、bevel 8–44px、厚度 12–44px、中间放大 0.03–0.06、色散 0–1、模糊 10–40px。
              设置值对应控件层；内容层与浮层按第 7 节比例自动换算。
            </p>
          </GlassCard>
        </div>

        <div className="settings-col">
          <GlassCard className="settings-card">
            <div className="settings-card__titles">
              <h2 className="section-title">外观与交互</h2>
              <p className="section-caption">主题切换即时生效；动效与触觉仅影响本机体验。</p>
            </div>

            <div className="setting-row" ref={themeRef}>
              <div className="setting-row__text">
                <span className="setting-row__label">深浅色</span>
                <span className="setting-row__desc">同时切换玻璃高光、描边与文字配色。</span>
              </div>
              <GlassTabs<ThemeTab>
                aria-label="主题"
                size="md"
                value={settings.theme}
                options={THEME_OPTIONS}
                onValueChange={handleThemeChange}
              />
            </div>

            <Switch
              label="减弱动效"
              description="关闭位移动画，只保留必要的透明度变化；系统 prefers-reduced-motion 也会被尊重。"
              checked={settings.reduceMotion}
              onChange={(checked) => {
                haptic.impact('light')
                updateSettings({ reduceMotion: checked })
              }}
              color="#6c5ce7"
              theme={settings.theme}
              size="md"
            />

            <Switch
              label="触觉反馈"
              description={haptic.supported ? '按钮点击、导航切换与保存操作触发轻触觉；不弹权限窗口。' : '当前浏览器不支持系统触觉反馈，已静默降级；开关保留但不可用。'}
              checked={settings.hapticEnabled}
              onChange={(checked) => {
                updateSettings({ hapticEnabled: checked })
                if (checked) haptic.impact('light')
              }}
              color="#6c5ce7"
              theme={settings.theme}
              size="md"
              disabled={!haptic.supported}
            />

            <p className="field-hint">
              触觉能力来自 @mxerf/tappt：Android / 桌面 Chromium 使用 navigator.vibrate，iOS Safari 17.4+ 使用隐藏 switch，
              iOS 26.5+ 通过 attach() 保证真实点击命中；其余环境静默跳过。
            </p>
          </GlassCard>

          <GlassCard className="settings-card">
            <div className="settings-card__titles">
              <h2 className="section-title">提醒</h2>
              <p className="section-caption">权限只在点击按钮的手势内请求；关闭页面后不保证准点提醒。</p>
            </div>

            <p className="status-line" role="status">
              <span className={permissionDot} aria-hidden="true" />
              <span>{permissionText}</span>
            </p>
            <p className="field-hint">
              提示音由 Web Audio 合成：首次点击页面后解锁；未解锁时系统通知正文会注明「点击页面后启用提示音」。
            </p>

            <div className="button-row">
              {permission === 'granted' ? (
                <HapticButton icon={<BellIcon />} iconPosition="start" onClick={() => void sendTestNotification()}>
                  发送测试通知
                </HapticButton>
              ) : permission === 'default' ? (
                <HapticButton
                  material="tinted"
                  className="bg-[var(--accent)] text-[var(--on-accent)]"
                  icon={<BellIcon />}
                  iconPosition="start"
                  onClick={() => void requestNotificationsFromClick()}
                >
                  开启通知
                </HapticButton>
              ) : permission === 'denied' ? (
                <HapticButton icon={<BellIcon />} iconPosition="start" onClick={recheckPermission}>
                  重新检查权限
                </HapticButton>
              ) : (
                <HapticButton icon={<BellIcon />} iconPosition="start" disabled>
                  开启通知
                </HapticButton>
              )}
            </div>
            {permission === 'unsupported' && (
              <p className="field-hint">不可用原因：Notification API 缺失或当前页面不是安全上下文（生产环境需 HTTPS）。</p>
            )}
            {permission === 'denied' && (
              <p className="field-hint">已拒绝，请在浏览器设置中开启通知权限；重新检查后无需刷新页面即可恢复。</p>
            )}
          </GlassCard>

          <GlassCard className="settings-card">
            <div className="settings-card__titles">
              <h2 className="section-title">数据</h2>
              <p className="section-caption">JSON 备份与合并导入；SQLite 仍是主存储。</p>
            </div>

            <p className="status-line">
              <span className={offline ? 'status-dot status-dot--warn' : 'status-dot'} aria-hidden="true" />
              <span>{offline ? 'SQLite 未连接 · 使用本地只读缓存' : 'SQLite 已连接'} · 当前 {events.length} 条倒数日</span>
            </p>

            <div className="button-row">
              <HapticButton icon={<DownloadIcon />} iconPosition="start" onClick={() => void handleExport()}>
                导出 JSON
              </HapticButton>
              <HapticButton
                icon={<UploadIcon />}
                iconPosition="start"
                disabled={offline || importing}
                aria-busy={importing}
                onClick={() => fileInputRef.current?.click()}
              >
                {importing ? '导入中…' : '导入 JSON'}
              </HapticButton>
              <input
                ref={fileInputRef}
                className="visually-hidden-file"
                type="file"
                accept="application/json,.json"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (file) void handleImportFile(file)
                }}
              />
            </div>
            <p className="field-hint">
              导入为合并模式：相同 id 跳过，不覆盖已有事件；单次最多 5000 条。{offline ? '后端恢复前导入不可用；仍可从缓存导出。' : ''}
            </p>
          </GlassCard>

          <GlassCard className="settings-card">
            <div className="settings-card__titles">
              <h2 className="section-title">连接与性能</h2>
              <p className="section-caption">前端缓存只用于加速与降级；服务端写入保证提醒不重复。</p>
            </div>
            <p className="status-line">
              <span className={offline ? 'status-dot status-dot--danger' : 'status-dot'} aria-hidden="true" />
              <span>{offline ? '后端不可达' : '后端 /api 可达'}</span>
            </p>
            <div className="button-row">
              <HapticButton size="sm" onClick={() => void reloadSettings()}>重新载入设置</HapticButton>
              <HapticButton size="sm" onClick={() => { haptic.impact('light'); void onRefreshEvents() }}>刷新事件列表</HapticButton>
            </div>
            <p className="field-hint">
              性能基线：拖动滑块期间自动采样；帧率低于 50fps 时会把模糊半径降到 12px 并提示一次。
            </p>
          </GlassCard>
        </div>
      </div>

      <p className="footer-note">
        所有能力（Notification / Vibration / Web Share / BroadcastChannel / Web Audio）在使用前均做特性检测；
        不支持的控件保留为禁用态并附说明，不会抛未捕获异常。
      </p>
    </div>
  )
}

export default SettingsPage
