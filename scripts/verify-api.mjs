import { Lunar } from 'lunar-javascript'

const base = 'http://127.0.0.1:3000'
const ids = []
const api = async (path, init = {}) => {
  const res = await fetch(base + path, { ...init, headers: { 'Content-Type': 'application/json', 'X-Time-Zone': 'UTC', ...(init.headers || {}) } })
  const body = await res.json().catch(() => null)
  return { status: res.status, body }
}
const assert = (cond, msg) => { if (!cond) throw new Error('ASSERT: ' + msg) }
const deleteAll = async (list) => { for (const id of list) await api('/api/events/' + id, { method: 'DELETE' }) }

try {
  // 1. validation
  const badTitle = await api('/api/events', { method: 'POST', body: JSON.stringify({ title: '   ', targetDate: new Date(Date.now() + 3600e3).toISOString() }) })
  assert(badTitle.status === 400 && badTitle.body.fields?.title, 'empty title rejected')
  const badPast = await api('/api/events', { method: 'POST', body: JSON.stringify({ title: 'past', targetDate: '2020-01-01T00:00:00.000Z' }) })
  assert(badPast.status === 400 && badPast.body.fields?.targetDate, 'past target rejected on create')
  const badSettings = await api('/api/settings', { method: 'PUT', body: JSON.stringify({ refraction: 99 }) })
  assert(badSettings.status === 400 && badSettings.body.fields?.refraction, 'out-of-range settings rejected')
  console.log('validation: ok')

  // 2. import past recurring events
  const lunarTarget = (y, m, d, tzOffsetHours = 8) => {
    const s = Lunar.fromYmd(y, m, d).getSolar()
    return new Date(Date.UTC(s.getYear(), s.getMonth() - 1, s.getDay(), -tzOffsetHours, 0, 0)).toISOString()
  }
  const lunarExpected = (y, m, d) => {
    const s = Lunar.fromYmd(y, m, d).getSolar()
    return new Date(Date.UTC(s.getYear(), s.getMonth() - 1, s.getDay(), -8, 0, 0)).toISOString()
  }
  const seed = [
    { id: 'verify-solar-yearly', title: 'verify solar yearly', targetDate: '2024-01-31T10:15:00.000Z', repeatRule: 'yearly', calendarType: 'solar', lunarDate: null },
    { id: 'verify-solar-monthly', title: 'verify solar monthly', targetDate: '2025-01-31T10:15:00.000Z', repeatRule: 'monthly', calendarType: 'solar', lunarDate: null },
    { id: 'verify-solar-weekly', title: 'verify solar weekly', targetDate: '2026-12-01T08:00:00.000Z', repeatRule: 'weekly', calendarType: 'solar', lunarDate: null },
    { id: 'verify-lunar-yearly', title: 'verify lunar yearly', targetDate: lunarTarget(2020, 8, 15), repeatRule: 'yearly', calendarType: 'lunar', lunarDate: '2020-08-15' },
    { id: 'verify-lunar-monthly', title: 'verify lunar monthly', targetDate: lunarTarget(2026, 8, 15), repeatRule: 'monthly', calendarType: 'lunar', lunarDate: '2026-08-15' },
    { id: 'verify-nonrepeat', title: 'verify nonrepeat', targetDate: '2026-12-17T10:00:00.000Z', repeatRule: 'none', calendarType: 'solar', lunarDate: null },
  ]
  ids.push(...seed.map(e => e.id))
  const imp = await api('/api/events/import', { method: 'POST', body: JSON.stringify({ events: seed }) })
  assert(imp.status === 201 && imp.body.imported === seed.length, 'import seeded events: ' + JSON.stringify(imp.body).slice(0, 200))

  const expire = async (id, timezone = 'UTC') => {
    const res = await fetch(`${base}/api/events/${id}/expire`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Time-Zone': timezone } })
    return { status: res.status, body: await res.json() }
  }

  const yearly = await expire('verify-solar-yearly')
  assert(yearly.body.action === 'rolled', 'solar yearly rolled')
  assert(yearly.body.event.targetDate === '2027-01-31T10:15:00.000Z', 'solar yearly expected 2027-01-31, got ' + yearly.body.event.targetDate)
  assert(yearly.body.event.remindedAt === null, 'solar yearly remindedAt reset')

  const monthly = await expire('verify-solar-monthly')
  assert(monthly.body.action === 'rolled', 'solar monthly rolled')
  assert(monthly.body.event.targetDate === '2026-12-31T10:15:00.000Z', 'solar monthly anchor day preserved expected 2026-12-31, got ' + monthly.body.event.targetDate)

  const weekly = await expire('verify-solar-weekly')
  assert(weekly.body.action === 'rolled', 'solar weekly rolled')
  assert(['2026-12-22T08:00:00.000Z', '2026-12-29T08:00:00.000Z'].includes(weekly.body.event.targetDate), 'solar weekly expected 2026-12-22/29, got ' + weekly.body.event.targetDate)

  const lunarYearly = await expire('verify-lunar-yearly', 'Asia/Shanghai')
  assert(lunarYearly.body.action === 'rolled', 'lunar yearly rolled: ' + JSON.stringify(lunarYearly.body))
  const expectedLunarY = lunarExpected(2027, 8, 15)
  assert(lunarYearly.body.event.targetDate === expectedLunarY, 'lunar yearly expected ' + expectedLunarY + ', got ' + lunarYearly.body.event.targetDate)
  assert(lunarYearly.body.event.lunarDate === '2027-08-15', 'lunar yearly lunarDate ' + lunarYearly.body.event.lunarDate)

  const lunarMonthly = await expire('verify-lunar-monthly', 'Asia/Shanghai')
  assert(lunarMonthly.body.action === 'rolled', 'lunar monthly rolled: ' + JSON.stringify(lunarMonthly.body))
  console.log('lunar monthly rolled to', lunarMonthly.body.event.lunarDate, lunarMonthly.body.event.targetDate, '(next after now)')
  assert(lunarMonthly.body.event.lunarDate > '2026-08-15' && Date.parse(lunarMonthly.body.event.targetDate) > Date.now(), 'lunar monthly advanced to next future lunar month: ' + lunarMonthly.body.event.lunarDate)
  assert(lunarMonthly.body.event.remindedAt === null, 'lunar monthly remindedAt reset')

  const non = await expire('verify-nonrepeat')
  assert(non.body.action === 'marked' && non.body.event.remindedAt !== null, 'non-repeat expire marks remindedAt')
  const non2 = await expire('verify-nonrepeat')
  assert(non2.body.action === 'noop', 'non-repeat expire is idempotent')
  console.log('rolling + non-repeat expiry: ok')

  // 3. remind claim idempotency
  const soon = await api('/api/events', { method: 'POST', body: JSON.stringify({ title: 'verify remind', targetDate: new Date(Date.now() + 120e3).toISOString(), repeatRule: 'none', reminderEnabled: true, reminderLeadMinutes: 5 }) })
  assert(soon.status === 201, 'create remind event')
  const remindId = soon.body.event.id
  ids.push(remindId)
  const { id: _id, remindedAt: _remindedAt, createdAt: _createdAt, ...soonInput } = soon.body.event
  const updated = await api('/api/events/' + remindId, { method: 'PUT', body: JSON.stringify({ ...soonInput, title: 'verify remind updated' }) })
  assert(updated.status === 200 && updated.body.event.title === 'verify remind updated' && updated.body.event.id === remindId, 'update event title')
  const fetched = await api('/api/events/' + remindId)
  assert(fetched.status === 200 && fetched.body.event.title === 'verify remind updated', 'read updated event')
  const r1 = await api('/api/events/' + remindId + '/remind', { method: 'POST' })
  assert(r1.body.claimed === true && r1.body.event.remindedAt, 'first remind claim wins')
  const r2 = await api('/api/events/' + remindId + '/remind', { method: 'POST' })
  assert(r2.body.claimed === false, 'second remind claim rejected')
  console.log('remind idempotency: ok')

  // 4. import dedupe
  const dup = await api('/api/events/import', { method: 'POST', body: JSON.stringify({ events: [seed[0]] }) })
  assert(dup.body.skipped >= 1 && dup.body.imported === 0, 'import dedupes same id')
  console.log('import dedupe: ok')
  console.log('ALL API CHECKS PASSED')
} finally {
  await deleteAll(ids)
}
