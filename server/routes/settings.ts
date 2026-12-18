import { Router } from 'express'
import type { ApiErrorBody } from '../../shared/types.js'
import * as store from '../db.js'
import { applySettingsPatch, validateSettingsPatch } from '../validate.js'

export const settingsRouter = Router()

/** GET /api/settings —— 读取 GlassSettings；无记录时返回默认值。 */
settingsRouter.get('/', (_req, res) => {
  try {
    res.json({ settings: store.getSettings() })
  } catch (error) {
    console.error('[settings] read failed', error)
    res.status(500).json({ error: '读取设置失败' } satisfies ApiErrorBody)
  }
})

/** PUT /api/settings —— 局部或全量更新；字段超出范围返回 400，不静默改值。 */
settingsRouter.put('/', (req, res) => {
  const result = validateSettingsPatch(req.body)
  if (!result.ok) {
    res.status(400).json({ error: '请检查设置字段', fields: result.fields } satisfies ApiErrorBody)
    return
  }
  try {
    const next = applySettingsPatch(store.getSettings(), result.value)
    const saved = store.saveSettings(next)
    res.json({ settings: saved })
  } catch (error) {
    console.error('[settings] write failed', error)
    res.status(500).json({ error: '保存设置失败，SQLite 未写入' } satisfies ApiErrorBody)
  }
})
