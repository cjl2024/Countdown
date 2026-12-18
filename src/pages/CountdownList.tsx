import { useEffect, useMemo, useState } from 'react'
import { GlassCard, GlassTabs, type GlassTabOption } from '@/components/liquid-glass'
import { HapticButton } from '@/components/HapticButton'
import { PlusIcon, SearchIcon } from '@/components/icons'
import { CountdownCard } from '@/features/countdown/CountdownCard'
import { useHaptic, useHapticGroup } from '@/features/haptic/useHaptic'
import { CATEGORY_LABELS, CATEGORY_ORDER } from '@/lib/format'
import type { CountdownEvent, EventCategory } from '@/shared/types'

type FilterValue = 'all' | EventCategory

const FILTER_OPTIONS: readonly GlassTabOption<FilterValue>[] = [
  { value: 'all', label: '全部' },
  ...CATEGORY_ORDER.map((category) => ({
    value: category as FilterValue,
    label: CATEGORY_LABELS[category],
  })),
]

export type CountdownListProps = {
  events: CountdownEvent[]
  loading: boolean
  offline: boolean
  onOpen: (event: CountdownEvent) => void
  onCreate: () => void
}

function matchesQuery(title: string, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const haystack = title.toLowerCase()
  if (haystack.includes(q)) return true
  // 轻量模糊匹配：查询字符按顺序出现也算命中（例如 “产发” 命中 “产品发布日”）。
  let index = 0
  for (const char of q) {
    index = haystack.indexOf(char, index)
    if (index === -1) return false
    index += 1
  }
  return true
}

function sortActive(a: CountdownEvent, b: CountdownEvent): number {
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
  return Date.parse(a.targetDate) - Date.parse(b.targetDate)
}

function sortExpired(a: CountdownEvent, b: CountdownEvent): number {
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
  return Date.parse(b.targetDate) - Date.parse(a.targetDate)
}

/**
 * CountdownList —— 首页玻璃卡片列表。
 * - 默认排序：置顶优先 → 最近到期优先；已过期事件归入「已结束」分组并降低透明度。
 * - 搜索按标题模糊匹配；分类筛选条保留，使用 GlassTabs；移动端单列，桌面端两列网格。
 * - 空态用 GlassCard 展示一行说明 + 新建按钮，不用插画。
 */
export function CountdownList({ events, loading, offline, onOpen, onCreate }: CountdownListProps) {
  const haptic = useHaptic()
  const filterRef = useHapticGroup<HTMLDivElement>()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<FilterValue>('all')
  const [now, setNow] = useState(() => Date.now())

  // 列表只展示“剩余天数”与分组：30s 一次即可；到期/滚动由提醒调度器与事件刷新即时驱动。
  // 这样 100 条事件时不必每秒重渲染整张列表，滚动更稳。
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') setNow(Date.now())
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  // 事件变化时立刻用当前时间重算，避免新建事件短暂落入错误分组。
  useEffect(() => {
    setNow(Date.now())
  }, [events])

  const { active, expired, matchCount } = useMemo(() => {
    const activeItems: CountdownEvent[] = []
    const expiredItems: CountdownEvent[] = []
    let matches = 0
    for (const event of events) {
      if (category !== 'all' && event.category !== category) continue
      if (!matchesQuery(event.title, query)) continue
      matches += 1
      const targetMs = Date.parse(event.targetDate)
      if (Number.isFinite(targetMs) && targetMs <= now) expiredItems.push(event)
      else activeItems.push(event)
    }
    activeItems.sort(sortActive)
    expiredItems.sort(sortExpired)
    return { active: activeItems, expired: expiredItems, matchCount: matches }
  }, [events, category, query, now])

  const hasFilters = query.trim() !== '' || category !== 'all'
  const expiredTotal = useMemo(
    () => events.filter((event) => {
      const target = Date.parse(event.targetDate)
      return Number.isFinite(target) && target <= now
    }).length,
    [events, now],
  )
  const clearFilters = () => {
    haptic.selection()
    setQuery('')
    setCategory('all')
  }

  return (
    <div className="page page-fade">
      <header className="page-header">
        <div className="page-header__text">
          <h1 className="app-title">GlassCountdown</h1>
          <p className="app-subtitle">液态玻璃倒数日 · 把重要日期放在看得见的地方</p>
        </div>
        <HapticButton
          material="tinted"
          className="bg-[var(--accent)] text-[var(--on-accent)]"
          icon={<PlusIcon />}
          iconPosition="start"
          onClick={onCreate}
        >
          新建倒数日
        </HapticButton>
      </header>

      {offline && (
        <div className="inline-notice" role="status">
          <span>后端不可达：当前展示本地只读缓存。恢复服务后可继续新建与编辑事件。</span>
        </div>
      )}

      <div className="toolbar-row">
        <div className="search-wrap">
          <SearchIcon aria-hidden="true" />
          <input
            type="search"
            className="glass-field search-input"
            placeholder="按标题搜索倒数日"
            aria-label="按标题搜索倒数日"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
          />
        </div>
        <div className="filter-scroll" ref={filterRef}>
          <GlassTabs<FilterValue>
            aria-label="按分类筛选"
            size="md"
            value={category}
            options={FILTER_OPTIONS}
            onValueChange={(next) => {
              haptic.selection()
              setCategory(next)
            }}
          />
        </div>
      </div>

      {!loading && events.length > 0 && (
        <p className="summary-line">
          <span>进行中 {events.length - expiredTotal}</span>
          <span>已结束 {expiredTotal}</span>
          <span>置顶 {events.filter((event) => event.pinned).length}</span>
          {hasFilters && <span>当前匹配 {matchCount}</span>}
        </p>
      )}

      {loading && events.length === 0 && (
        <div className="card-grid" role="status" aria-label="正在加载倒数日">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="skeleton skeleton-card" aria-hidden="true" />
          ))}
        </div>
      )}

      {!loading && events.length === 0 && (
        <GlassCard className="empty-card">
          <p>还没有倒数日，创建第一条，让重要日期开始跳动。</p>
          <HapticButton
            material="tinted"
            className="bg-[var(--accent)] text-[var(--on-accent)]"
            icon={<PlusIcon />}
            iconPosition="start"
            onClick={onCreate}
          >
            新建倒数日
          </HapticButton>
        </GlassCard>
      )}

      {!loading && events.length > 0 && matchCount === 0 && (
        <GlassCard className="empty-card">
          <p>没有匹配当前搜索或分类的倒数日。</p>
          <HapticButton onClick={clearFilters}>清除筛选</HapticButton>
        </GlassCard>
      )}

      {active.length > 0 && (
        <section className="event-group" aria-label="进行中的倒数日">
          <h2 className="group-heading">
            进行中 <span className="group-count">{active.length}</span>
          </h2>
          <div className="card-grid">
            {active.map((event) => (
              <CountdownCard key={event.id} event={event} now={now} onOpen={onOpen} />
            ))}
          </div>
        </section>
      )}

      {expired.length > 0 && (
        <section className="event-group" aria-label="已结束的倒数日">
          <h2 className="group-heading">
            已结束 <span className="group-count">{expired.length}</span>
          </h2>
          <div className="card-grid">
            {expired.map((event) => (
              <CountdownCard key={event.id} event={event} now={now} onOpen={onOpen} expired />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

export default CountdownList
