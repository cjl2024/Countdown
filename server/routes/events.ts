import { randomUUID } from 'node:crypto'
import { Router, type Request } from 'express'
import type {
  ApiErrorBody,
  CountdownEvent,
  ExpireResponse,
  ImportResponse,
  RemindResponse,
} from '../../shared/types.js'
import * as store from '../db.js'
import { normalizeTimeZone, rollEventIfDue } from '../time.js'
import { validateEventInput } from '../validate.js'

export const eventsRouter = Router()

/** 客户端把 IANA 时区放在 X-Time-Zone 头里；重复滚动按它计算本地日历。 */
function timeZoneOf(req: Request): string {
  return normalizeTimeZone(req.get('x-time-zone') ?? req.query.timezone)
}

function notFound(): ApiErrorBody {
  return { error: '倒数日不存在或已被删除' }
}

/** GET /api/events —— 列表（置顶优先、最近到期优先）。 */
eventsRouter.get('/', (_req, res) => {
  res.json({ events: store.listEvents() })
})

/** GET /api/events/export —— 导出 JSON 快照。必须放在 /:id 之前。 */
eventsRouter.get('/export', (_req, res) => {
  res.json({
    app: 'com.glasscountdown',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    events: store.listEvents(),
  })
})

/** POST /api/events/import —— 合并导入；同 id 跳过，不覆盖已有事件。 */
eventsRouter.post('/import', (req, res) => {
  const rawEvents = (req.body as { events?: unknown } | undefined)?.events
  if (!Array.isArray(rawEvents)) {
    res.status(400).json({ error: '导入文件缺少 events 数组' } satisfies ApiErrorBody)
    return
  }

  const nowIso = new Date().toISOString()
  let imported = 0
  let skipped = 0
  const errors: string[] = []

  try {
    store.runInTransaction(() => {
      for (const raw of rawEvents) {
        if (rawEvents.length > 5000) throw new Error('单次最多导入 5000 条事件')
        const result = validateEventInput(raw, { mustBeFuture: false })
        if (!result.ok) {
          skipped += 1
          errors.push(Object.values(result.fields)[0] ?? '事件字段无效')
          continue
        }
        const source = raw as Partial<CountdownEvent>
        const id = typeof source.id === 'string' && source.id.trim().length >= 8 && source.id.length <= 80 ? source.id : randomUUID()
        if (store.getEvent(id)) {
          skipped += 1
          continue
        }
        const createdAt = typeof source.createdAt === 'string' && Number.isFinite(Date.parse(source.createdAt))
          ? new Date(source.createdAt).toISOString()
          : nowIso
        const remindedAt = typeof source.remindedAt === 'string' && Number.isFinite(Date.parse(source.remindedAt))
          ? new Date(source.remindedAt).toISOString()
          : null
        store.insertEvent({ ...result.value, id, remindedAt, createdAt })
        imported += 1
      }
    })
  } catch (error) {
    if (rawEvents.length > 5000) {
      res.status(400).json({ error: '单次最多导入 5000 条事件' } satisfies ApiErrorBody)
      return
    }
    console.error('[events] import failed', error)
    res.status(500).json({ error: '导入失败，数据库未写入任何事件' } satisfies ApiErrorBody)
    return
  }

  const body: ImportResponse & { errors?: string[] } = {
    imported,
    skipped,
    events: store.listEvents(),
    ...(errors.length ? { errors: errors.slice(0, 10) } : {}),
  }
  res.status(imported > 0 ? 201 : 200).json(body)
})

/** POST /api/events —— 新建。 */
eventsRouter.post('/', (req, res) => {
  const result = validateEventInput(req.body, { mustBeFuture: true })
  if (!result.ok) {
    res.status(400).json({ error: '请检查表单字段', fields: result.fields } satisfies ApiErrorBody)
    return
  }
  const event: CountdownEvent = {
    ...result.value,
    id: randomUUID(),
    remindedAt: null,
    createdAt: new Date().toISOString(),
  }
  try {
    store.insertEvent(event)
    res.status(201).json({ event })
  } catch (error) {
    console.error('[events] insert failed', error)
    res.status(500).json({ error: '保存失败，SQLite 未写入' } satisfies ApiErrorBody)
  }
})

eventsRouter.get('/:id', (req, res) => {
  const event = store.getEvent(req.params.id)
  if (!event) {
    res.status(404).json(notFound())
    return
  }
  res.json({ event })
})

/** PUT /api/events/:id —— 编辑；改期或改提醒设置时重置 remindedAt，让新时间可再次提醒。 */
eventsRouter.put('/:id', (req, res) => {
  const existing = store.getEvent(req.params.id)
  if (!existing) {
    res.status(404).json(notFound())
    return
  }
  const result = validateEventInput(req.body, { mustBeFuture: true })
  if (!result.ok) {
    res.status(400).json({ error: '请检查表单字段', fields: result.fields } satisfies ApiErrorBody)
    return
  }
  const reminderChanged =
    existing.targetDate !== result.value.targetDate ||
    existing.reminderEnabled !== result.value.reminderEnabled ||
    existing.reminderLeadMinutes !== result.value.reminderLeadMinutes
  const updated: CountdownEvent = {
    ...existing,
    ...result.value,
    id: existing.id,
    createdAt: existing.createdAt,
    remindedAt: reminderChanged ? null : existing.remindedAt,
  }
  try {
    store.updateEvent(updated)
    res.json({ event: updated })
  } catch (error) {
    console.error('[events] update failed', error)
    res.status(500).json({ error: '更新失败，SQLite 未写入' } satisfies ApiErrorBody)
  }
})

eventsRouter.delete('/:id', (req, res) => {
  try {
    const removed = store.deleteEvent(req.params.id)
    if (!removed) {
      res.status(404).json(notFound())
      return
    }
    res.json({ ok: true })
  } catch (error) {
    console.error('[events] delete failed', error)
    res.status(500).json({ error: '删除失败，SQLite 未写入' } satisfies ApiErrorBody)
  }
})

/**
 * POST /api/events/:id/remind —— 提前提醒的原子领取。
 * 只有 reminderEnabled、remindedAt 为空、now 在 [target - lead, target) 内才写 remindedAt；
 * 多标签页同时轮询时，只有一个请求会得到 claimed=true。
 */
eventsRouter.post('/:id/remind', (req, res) => {
  const now = new Date()
  const result = store.runInTransaction((): RemindResponse | null => {
    const event = store.getEvent(req.params.id)
    if (!event) return null
    const targetMs = Date.parse(event.targetDate)
    const leadMs = event.reminderLeadMinutes * 60_000
    const due = event.reminderEnabled && event.remindedAt === null && Number.isFinite(targetMs) && now.getTime() >= targetMs - leadMs && now.getTime() < targetMs
    if (!due) return { claimed: false, event }
    const remindedAt = now.toISOString()
    store.setRemindedAt(event.id, remindedAt)
    return { claimed: true, event: { ...event, remindedAt } }
  })
  if (!result) {
    res.status(404).json(notFound())
    return
  }
  res.json(result)
})

/**
 * POST /api/events/:id/expire —— 到期处理（服务端完成重复滚动）。
 * - repeatRule != none：滚动到下一个未来周期，lunar 事件按农历年/月推进，remindedAt 清零；
 * - repeatRule == none：首次到期把 remindedAt 写成当前时间（若提前提醒已写则不重复）；
 * - 若 targetDate 仍晚于 now（已被另一标签页滚动），返回 noop，保证多标签页只滚动一次。
 */
eventsRouter.post('/:id/expire', (req, res) => {
  const now = new Date()
  const timeZone = timeZoneOf(req)
  const result = store.runInTransaction((): ExpireResponse | null => {
    const event = store.getEvent(req.params.id)
    if (!event) return null
    const targetMs = Date.parse(event.targetDate)
    if (!Number.isFinite(targetMs) || targetMs > now.getTime()) {
      return { action: 'noop', event }
    }
    if (event.repeatRule !== 'none') {
      const rolled = rollEventIfDue(event, now, timeZone)
      if (!rolled.rolled) return { action: 'noop', event }
      store.updateEvent(rolled.event)
      return { action: 'rolled', event: rolled.event, previousTargetDate: event.targetDate }
    }
    if (event.remindedAt === null) {
      const remindedAt = now.toISOString()
      store.setRemindedAt(event.id, remindedAt)
      return { action: 'marked', event: { ...event, remindedAt } }
    }
    return { action: 'noop', event }
  })
  if (!result) {
    res.status(404).json(notFound())
    return
  }
  res.json(result)
})
