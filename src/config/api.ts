import type {
  ApiErrorBody,
  EventInput,
  EventResponse,
  EventsResponse,
  ExpireResponse,
  ExportResponse,
  ImportEventInput,
  ImportResponse,
  RemindResponse,
  SettingsPatch,
  SettingsResponse,
} from '@/shared/types'

/**
 * 打包预留：API base 一律从 VITE_API_BASE 读取；网页同源部署时为空字符串。
 * 禁止在页面里硬编码 http://localhost:3000 —— 开发环境由 Vite 代理 /api。
 */
export const API_BASE: string = import.meta.env.VITE_API_BASE ?? ''

/** 当前 IANA 时区；服务端重复滚动按它计算本地日历。 */
export function getTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

export class ApiRequestError extends Error {
  status: number
  fields?: Record<string, string>
  constructor(message: string, status = 0, fields?: Record<string, string>) {
    super(message)
    this.name = 'ApiRequestError'
    this.status = status
    this.fields = fields
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set('Accept', 'application/json')
  headers.set('X-Time-Zone', getTimeZone())
  if (init.body !== undefined && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')

  let response: Response
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers,
      signal: init.signal ?? (typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(15000) : undefined),
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') throw new ApiRequestError('请求超时，请检查后端服务', 0)
    throw new ApiRequestError('无法连接后端服务', 0)
  }

  if (response.status === 204) return undefined as T
  const text = await response.text()
  let body: unknown = null
  if (text) {
    try {
      body = JSON.parse(text)
    } catch {
      body = null
    }
  }
  if (!response.ok) {
    const err = (body ?? {}) as ApiErrorBody
    throw new ApiRequestError(err.error || `请求失败（HTTP ${response.status}）`, response.status, err.fields)
  }
  return body as T
}

/** 所有后端请求的唯一出口，自动带上时区头并统一错误格式。 */
export const api = {
  getSettings: () => request<SettingsResponse>('/api/settings'),
  saveSettings: (patch: SettingsPatch) =>
    request<SettingsResponse>('/api/settings', { method: 'PUT', body: JSON.stringify(patch) }),
  listEvents: () => request<EventsResponse>('/api/events'),
  createEvent: (input: EventInput) =>
    request<EventResponse>('/api/events', { method: 'POST', body: JSON.stringify(input) }),
  updateEvent: (id: string, input: EventInput) =>
    request<EventResponse>(`/api/events/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(input) }),
  deleteEvent: (id: string) =>
    request<{ ok: true }>(`/api/events/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  remindEvent: (id: string) =>
    request<RemindResponse>(`/api/events/${encodeURIComponent(id)}/remind`, { method: 'POST' }),
  expireEvent: (id: string) =>
    request<ExpireResponse>(`/api/events/${encodeURIComponent(id)}/expire`, { method: 'POST' }),
  exportEvents: () => request<ExportResponse>('/api/events/export'),
  importEvents: (events: ImportEventInput[]) =>
    request<ImportResponse>('/api/events/import', { method: 'POST', body: JSON.stringify({ events }) }),
}
