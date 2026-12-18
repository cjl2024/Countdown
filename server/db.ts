import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import {
  DEFAULT_GLASS_SETTINGS,
  type CalendarType,
  type ColorToken,
  type CountdownEvent,
  type EventCategory,
  type GlassSettings,
  type RepeatRule,
} from '../shared/types.js'

/** SQLite 主存储。路径可用 GLASSCOUNTDOWN_DATA_DIR 覆盖；默认 <cwd>/server/data。 */
const dataDir = process.env.GLASSCOUNTDOWN_DATA_DIR
  ? path.resolve(process.env.GLASSCOUNTDOWN_DATA_DIR)
  : path.join(process.cwd(), 'server', 'data')
fs.mkdirSync(dataDir, { recursive: true })

export const dbPath = path.join(dataDir, 'glasscountdown.db')
export const db = new Database(dbPath)

db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')

db.exec(`
  CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    target_date TEXT NOT NULL,
    calendar_type TEXT NOT NULL DEFAULT 'solar',
    lunar_date TEXT,
    repeat_rule TEXT NOT NULL DEFAULT 'none',
    pinned INTEGER NOT NULL DEFAULT 0,
    category TEXT NOT NULL DEFAULT 'life',
    color_token TEXT NOT NULL DEFAULT 'accent',
    notes TEXT NOT NULL DEFAULT '',
    reminder_enabled INTEGER NOT NULL DEFAULT 0,
    reminder_lead_minutes INTEGER NOT NULL DEFAULT 60,
    reminded_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_events_target_date ON events(target_date);
  CREATE INDEX IF NOT EXISTS idx_events_pinned ON events(pinned);

  CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`)

type EventRow = {
  id: string
  title: string
  target_date: string
  calendar_type: string
  lunar_date: string | null
  repeat_rule: string
  pinned: number
  category: string
  color_token: string
  notes: string
  reminder_enabled: number
  reminder_lead_minutes: number
  reminded_at: string | null
  created_at: string
}

function rowToEvent(row: EventRow): CountdownEvent {
  return {
    id: row.id,
    title: row.title,
    targetDate: row.target_date,
    calendarType: row.calendar_type as CalendarType,
    lunarDate: row.lunar_date,
    repeatRule: row.repeat_rule as RepeatRule,
    pinned: row.pinned === 1,
    category: row.category as EventCategory,
    colorToken: row.color_token as ColorToken,
    notes: row.notes,
    reminderEnabled: row.reminder_enabled === 1,
    reminderLeadMinutes: row.reminder_lead_minutes,
    remindedAt: row.reminded_at,
    createdAt: row.created_at,
  }
}

/** 列表默认按置顶优先、最近到期优先排序；分组与搜索由前端完成。 */
export function listEvents(): CountdownEvent[] {
  const rows = db
    .prepare('SELECT * FROM events ORDER BY pinned DESC, target_date ASC, created_at ASC')
    .all() as EventRow[]
  return rows.map(rowToEvent)
}

export function getEvent(id: string): CountdownEvent | null {
  const row = db.prepare('SELECT * FROM events WHERE id = ?').get(id) as EventRow | undefined
  return row ? rowToEvent(row) : null
}

export function insertEvent(event: CountdownEvent): CountdownEvent {
  db.prepare(
    `INSERT INTO events (
      id, title, target_date, calendar_type, lunar_date, repeat_rule, pinned, category, color_token,
      notes, reminder_enabled, reminder_lead_minutes, reminded_at, created_at
    ) VALUES (
      @id, @title, @targetDate, @calendarType, @lunarDate, @repeatRule, @pinned, @category, @colorToken,
      @notes, @reminderEnabled, @reminderLeadMinutes, @remindedAt, @createdAt
    )`,
  ).run({
    ...event,
    pinned: event.pinned ? 1 : 0,
    reminderEnabled: event.reminderEnabled ? 1 : 0,
  })
  return event
}

/** 全量写回一条事件的字段（id 与 createdAt 由调用方保留）。 */
export function updateEvent(event: CountdownEvent): CountdownEvent {
  db.prepare(
    `UPDATE events SET
      title = @title,
      target_date = @targetDate,
      calendar_type = @calendarType,
      lunar_date = @lunarDate,
      repeat_rule = @repeatRule,
      pinned = @pinned,
      category = @category,
      color_token = @colorToken,
      notes = @notes,
      reminder_enabled = @reminderEnabled,
      reminder_lead_minutes = @reminderLeadMinutes,
      reminded_at = @remindedAt
    WHERE id = @id`,
  ).run({
    ...event,
    pinned: event.pinned ? 1 : 0,
    reminderEnabled: event.reminderEnabled ? 1 : 0,
  })
  return event
}

/** 仅更新服务端维护的提醒时间戳，避免与前端编辑互相覆盖。 */
export function setRemindedAt(id: string, remindedAt: string | null): void {
  db.prepare('UPDATE events SET reminded_at = ? WHERE id = ?').run(remindedAt, id)
}

/** 在单个 IMMEDIATE 事务里执行读—改—写，供提醒领取与重复滚动防并发重入。 */
export function runInTransaction<T>(fn: () => T): T {
  const tx = db.transaction(fn)
  return tx.immediate()
}

export function deleteEvent(id: string): boolean {
  return db.prepare('DELETE FROM events WHERE id = ?').run(id).changes > 0
}

function normalizeSettings(raw: unknown): GlassSettings {
  const value = raw && typeof raw === 'object' ? (raw as Partial<GlassSettings>) : {}
  return {
    ...DEFAULT_GLASS_SETTINGS,
    ...value,
    schemaVersion: 1,
    // 对旧版本 / 被手改的数据库做一次温和迁移：布尔字段与主题回落到合法值。
    theme: value.theme === 'dark' ? 'dark' : 'light',
    reduceMotion: value.reduceMotion === true,
    hapticEnabled: value.hapticEnabled !== false,
  }
}

/** 读取设置；没有记录时返回默认值（不提前写入，首次 PUT 才落库）。 */
export function getSettings(): GlassSettings {
  const row = db.prepare('SELECT json FROM settings WHERE id = 1').get() as { json: string } | undefined
  if (!row) return { ...DEFAULT_GLASS_SETTINGS }
  try {
    return normalizeSettings(JSON.parse(row.json))
  } catch {
    return { ...DEFAULT_GLASS_SETTINGS }
  }
}

export function saveSettings(settings: GlassSettings): GlassSettings {
  const normalized = normalizeSettings(settings)
  db.prepare(
    `INSERT INTO settings (id, json, updated_at) VALUES (1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at`,
  ).run(JSON.stringify(normalized), new Date().toISOString())
  return normalized
}

export function closeDb(): void {
  try {
    db.close()
  } catch {
    // 进程退出时忽略已关闭的连接。
  }
}
