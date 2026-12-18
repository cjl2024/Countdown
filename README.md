# GlassCountdown · 液态玻璃倒数日

命名空间：`com.glasscountdown`。一个跨平台的倒数日 Web 应用：React 19 + Vite 6 + Tailwind CSS v4 前端，Express 5 + better-sqlite3 后端，液态玻璃来自 [bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass) 的 shadcn registry（MIT）。

> 第一阶段（MVP 闭环）与第二阶段（增强）均已实现；第三阶段（PWA/Web Push、Capacitor + APK、离线内嵌 Node、多语言/云同步）未在本次范围内。

## 快速开始

环境：**Node.js 24 LTS + npm**（开发时实测 Node v24.19.0 / npm 11.17.0）。

```sh
npm install
npm run dev        # API :3000 + Vite :5173（/api 代理到 :3000）
# 打开 http://127.0.0.1:5173
```

生产（单进程 Node，托管 `dist/`）：

```sh
npm run build      # tsc 类型检查 + vite build 到 dist/ + 服务端编译到 dist-server/
npm start          # http://127.0.0.1:3000
```

其他命令：

```sh
npm run typecheck  # 前后端 TypeScript 检查
npm run verify:api # 在 API 已启动（:3000）时运行后端冒烟校验（会自行清理测试事件）
```

环境变量：

| 变量 | 用途 | 默认 |
| --- | --- | --- |
| `PORT` | Express 端口 | `3000` |
| `HOST` | Express 绑定地址 | `127.0.0.1` |
| `VITE_API_BASE` | 前端 API 根地址（构建时注入；同源留空） | `''` |
| `GLASSCOUNTDOWN_DATA_DIR` | SQLite 数据目录 | `<cwd>/server/data` |

> 部署前提：**生产环境必须 HTTPS**；本地开发用 `localhost` / `127.0.0.1`（两者都是安全上下文）。非安全上下文中通知 / 部分原生能力会按特性检测降级，不会抛未捕获异常。

## 架构

```
React 19 SPA (src/)
  AppShell ── hash 路由：#/countdown、#/calendar、#/settings、#/event/:id
    ├─ GlassProvider ── /api/settings + localStorage 缓存
    │     ├─ 写入 documentElement 的 6 个 --glass-* CSS 变量、data-theme、.dark
    │     └─ setGlassRuntime() ── 通知所有 GlassLayer / GlassLens 立即重绘
    ├─ reminderScheduler ── 30s 轮询 + visibilitychange 补检 + 最近到期精确计时器
    │     ├─ POST /api/events/:id/remind（原子领取提前提醒，写 remindedAt）
    │     └─ POST /api/events/:id/expire（重复事件服务端滚动，lunar 用农历周期）
    ├─ NativeBridge ── Notification / Vibration 降级 / Web Share / Web Audio 合成
    └─ 页面：CountdownList / CountdownDetail / CalendarView / SettingsPage
Express 5 (server/)
  ├─ /api/events  CRUD、export、import、/:id/remind、/:id/expire
  ├─ /api/settings GET/PUT
  ├─ server/time.ts     IANA 时区换算 + 公历/农历重复滚动
  ├─ server/validate.ts 字段校验（与 shared/types.ts 对齐）
  └─ better-sqlite3     server/data/glasscountdown.db
```

### 目录结构

```
glass-countdown/                    # 当前工作目录即项目根
  package.json  vite.config.ts  tsconfig.json  tsconfig.server.json
  tailwind.config.ts  components.json  index.html  README.md  .gitignore  .nvmrc
  shared/types.ts                   # CountdownEvent / GlassSettings / Reminder + API 契约
  types/lunar-javascript.d.ts       # lunar-javascript 的最小环境声明
  scripts/verify-api.mjs            # 后端冒烟校验（可重复运行）
  public/icons/glass.svg
  server/
    index.ts  db.ts  time.ts  validate.ts
    routes/events.ts  routes/settings.ts
    data/                           # SQLite 文件（运行时生成，不入库）
  src/
    main.tsx  App.tsx  index.css  vite-env.d.ts
    config/api.ts                   # API_BASE = import.meta.env.VITE_API_BASE ?? ''
    native/NativeBridge.ts          # 震动/通知/分享/提示音统一抽象
    components/
      BottomNav.tsx  HapticButton.tsx  icons.tsx
      liquid-glass/                 # shadcn@4.24.1 从 registry 复制的组件
        glass-runtime.ts            # GlassCountdown 新增：全局参数 → WebGL 的桥
        controls/                   # RangeSlider / Switch / Checkbox / Icon 等
    glass/
      GlassProvider.tsx  useGlassParams.ts  glassDefaults.ts  useEffectiveReducedMotion.ts
    pages/CountdownList.tsx  CountdownDetail.tsx  CalendarView.tsx  SettingsPage.tsx
    features/countdown/
      useCountdown.ts  CountdownCard.tsx  EventFormDialog.tsx  lunar.ts  eventSync.ts
    features/reminder/useNotifications.ts  reminderScheduler.ts
    features/haptic/useHaptic.ts
    features/effects/BackgroundGlow.tsx
    lib/format.ts
    styles/glass-tokens.css
```

## 数据契约

完整定义见 [shared/types.ts](shared/types.ts)（前后端唯一来源）。

### CountdownEvent

| 字段 | 类型 | 默认 / 约束 |
| --- | --- | --- |
| `id` | `string` | `crypto.randomUUID()`，不可变 |
| `title` | `string` | 必填，去首尾空格，1–64 字符 |
| `targetDate` | `string` | 必填，UTC ISO 8601，创建/编辑时晚于当前时间 |
| `calendarType` | `'solar' \| 'lunar'` | `'solar'` |
| `lunarDate` | `string \| null` | 仅 lunar 存原始农历串，如 `"2026-08-15"` |
| `repeatRule` | `'none' \| 'yearly' \| 'monthly' \| 'weekly'` | `'none'` |
| `pinned` | `boolean` | `false` |
| `category` | `'life' \| 'work' \| 'anniversary' \| 'deadline'` | `'life'` |
| `colorToken` | `'accent' \| 'warm' \| 'success' \| 'danger' \| 'neutral'` | `'accent'` |
| `notes` | `string` | `''`，0–200 字符 |
| `reminderEnabled` | `boolean` | `false` |
| `reminderLeadMinutes` | `number` | `60`，1–10080 的整数分钟 |
| `remindedAt` | `string \| null` | `null`；服务端写入，防重 |
| `createdAt` | `string` | `new Date().toISOString()`，不可变 |

### GlassSettings

| 字段 | 默认 | 范围 |
| --- | --- | --- |
| `schemaVersion` | `1` | 迁移用 |
| `refraction` | `1.5` | 1.1–1.8 |
| `bevel` | `26` | 8–44 px |
| `thickness` | `26` | 12–44 px |
| `magnify` | `0.04` | 0.03–0.06 |
| `dispersion` | `0.25` | 0–1 |
| `blurRadius` | `16` | 10–40 px |
| `theme` | 首次取系统偏好 | `'light' \| 'dark'` |
| `reduceMotion` | `false` | boolean（同时尊重系统 `prefers-reduced-motion`） |
| `hapticEnabled` | `true` | boolean |

`Reminder` 为提醒通知载荷（`eventId/title/targetDate/kind/message/createdAt`），不落库；防重仍由 `remindedAt` 承担。

## API

所有前端请求经 [src/config/api.ts](src/config/api.ts)，自动带 `X-Time-Zone`（IANA 时区）并统一错误格式 `{ error, fields? }`。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查 |
| GET | `/api/events` | 列表，置顶优先 → 最近到期优先 |
| POST | `/api/events` | 新建；失败返回 400 + `fields` |
| GET | `/api/events/:id` | 单条 |
| PUT | `/api/events/:id` | 编辑；改期或改提醒设置时重置 `remindedAt` |
| DELETE | `/api/events/:id` | 删除 |
| POST | `/api/events/:id/remind` | 提前提醒原子领取：只在 `[target-lead, target)` 且 `remindedAt=null` 时写入并 `claimed=true` |
| POST | `/api/events/:id/expire` | 到期处理：重复事件滚动到下一个未来周期并清空 `remindedAt`；非重复首次写 `remindedAt`；已处理返回 `noop` |
| GET | `/api/events/export` | 导出 JSON 快照（`app: com.glasscountdown, schemaVersion: 1`） |
| POST | `/api/events/import` | 合并导入；同 id 跳过，单次最多 5000 条 |
| GET | `/api/settings` | 读取 GlassSettings |
| PUT | `/api/settings` | 局部/全量更新；越界返回 400 |

### 时区与重复滚动

- `targetDate` 永远存 UTC ISO；展示用 `Intl.DateTimeFormat` 按浏览器本地时区格式化。
- 服务端滚动通过 `X-Time-Zone` 取得用户 IANA 时区，按**当地日历**推进年/月/周，并保留本地时分秒；月末/闰年自动收敛（例如 1 月 31 日 → 2 月 28 日 → 3 月 31 日，始终以最初锚点日号为基准）。
- 农历事件同时保留 `calendarType='lunar'` 与 `lunarDate`；`lunar-javascript` 负责公历/农历换算。农历年/月按农历周期推进并写回新的 `lunarDate` 与公历 `targetDate`；农历每周按公历 7 天推进并同步 `lunarDate`。
- 滚动在 `POST /api/events/:id/expire` 的 SQLite IMMEDIATE 事务内完成；重复调用是幂等的（目标已到未来时返回 `noop`）。

## 液态玻璃参数如何生效

`liquid-glass` 的公开 props 不提供全局的折射率 / bevel / 厚度 / 色散调节，因此没有替换成 `backdrop-filter` 毛玻璃，而是保留 WebGL2 引擎并做最小增补：

1. **新增** [glass-runtime.ts](src/components/liquid-glass/glass-runtime.ts)：保存全局六项参数；定义三层材质换算因子。
2. [glass-layer.tsx](src/components/liquid-glass/glass-layer.tsx)：新增可选 `layer` prop；渲染时读取全局运行时并合并进 `GlassOptics`；订阅参数变化触发重绘。**未改任何 shader 常量或 GLSL**。
3. [glass-card.tsx](src/components/liquid-glass/glass-card.tsx)：`layer` 默认 `'content'`；补充 React 19 `ref` 透传（供触觉 attach）。
4. [glass-button.tsx](src/components/liquid-glass/glass-button.tsx)：`GlassLayer` 传 `layer="control"`。
5. [glass-dialog.tsx](src/components/liquid-glass/glass-dialog.tsx)：对话框内 `GlassCard` 传 `layer="overlay"`。
6. [glass-lens.tsx](src/components/liquid-glass/glass-lens.tsx)：导航选中胶囊的镜片读取并订阅全局参数。
7. [BottomNav.tsx](src/components/BottomNav.tsx)：外层胶囊用 `GlassLayer` 常驻 WebGL 玻璃，内部仍用 `GlassTabs` 的弹簧镜片。

其余 `src/components/liquid-glass/` 文件保持 registry 原样。`controls/RangeSlider` 与 `Switch` 使用自带的 WebGL 运行时。

### 参数 → 引擎映射

| 设置 | CSS 变量 | 引擎映射 |
| --- | --- | --- |
| `refraction` | `--glass-refraction` | 乘到 `GlassOptics.refraction`（内容层 ×0.7、控件层 ×1、浮层 ×1.2） |
| `bevel` | `--glass-bevel` | 以控件层目标 px 换算为 `GlassOptics.bevel` 倍率；内容层 ×12/26、浮层 ×44/26 |
| `thickness` | `--glass-thickness` | 引擎没有独立 thickness uniform，映射为 `bendDepth` 倍率（折射带深度）；内容层 ×12/26、浮层 ×44/26 |
| `magnify` | `--glass-magnify` | 写入 `GlassOptics.magnify`；内容层 ×0.75、浮层 ×1.5 |
| `dispersion` | `--glass-dispersion` | 写入 `GlassOptics.dispersion`；内容层 ×0.55、浮层 ×1.2 |
| `blurRadius` | `--glass-blur` | 内容/控件层直接使用；浮层 ×1.5（默认 16 → 24px） |

默认值下得到第 7 节的目标：内容层 blur 16 / bevel 12 / thickness 12 / magnify 0.03；控件层 16 / 26 / 26 / 0.04；浮层 24 / 44 / 44 / 0.06。

> 性能保护：设置页在拖动滑块期间采样 700ms；若低于 50fps 且 `blurRadius > 12`，自动降到 12px 并提示一次。

## 提醒、权限与降级

| 能力 | 触发 / 授权 | 缺失或被拒时的降级 |
| --- | --- | --- |
| 通知 | 首次进入用 `GlassDialog` 解释；只有点击「开启通知」才在用户手势里调用 `Notification.requestPermission()`；拒绝后不再自动弹窗 | 页面内 `GlassToaster` + 标题闪烁；设置页显示「已拒绝，请在浏览器设置中开启」；非安全上下文禁用按钮并说明 |
| 提示音 | 首次 `pointerdown` / `keydown` 解锁 AudioContext | 未解锁时系统通知正文注明「点击页面后启用提示音」；仍会弹出通知 |
| 触觉 | `@mxerf/tappt`：Android/Chromium `navigator.vibrate`，iOS 17.4+ 隐藏 switch，iOS 26.5+ `attach()`；不弹权限 | 不支持时 tappt noop；设置页开关禁用并附说明；关闭开关后完全 no-op |
| 分享 | `navigator.share` 特性检测（NativeBridge 预留） | 返回 `unsupported`，不抛异常 |
| 多标签页同步 | `BroadcastChannel('glasscountdown:events')` | 降级到 `storage` 事件；再不可用则接受不同步，服务端 `remindedAt` / 滚动结果仍防重 |
| 本地缓存 | `localStorage` + try/catch | 失败切内存模式并提示「当前浏览器存储受限，刷新后数据会丢失」；SQLite 仍是主存储 |
| 后端不可达 | — | 设置用本地缓存（或默认值）；事件降级为 localStorage 只读缓存并提示；导入禁用，导出可从缓存生成 |

### 提醒能力边界（写死）

- 仅在页面打开且未被浏览器冻结时可靠触发；关闭页面或后台冻结不保证准点提醒。
- `reminderScheduler` 每 30s 轮询一次，监听 `visibilitychange` 在页面重新可见时立即补检，并为最近到期时刻设置精确计时器。
- 提前提醒条件：`reminderEnabled && remindedAt === null && target - now <= reminderLeadMinutes * 60000`（且未到 target）。服务端原子领取并写 `remindedAt`，多标签页只有一个 `claimed=true`。
- 到期：重复事件滚动并清空 `remindedAt`，同时发出一次「已到期，已进入下一周期」通知；非重复事件首次到期写 `remindedAt` 并通知一次。
- 刷新页面后，已写 `remindedAt` 的非重复事件不会再次通知；若提前提醒已触发、到期时页面仍打开，会在到期瞬间补发「已到期」通知与屏幕边缘脉冲特效。

## 功能清单（第一、二阶段）

第一阶段（MVP）：
- [x] Express + SQLite；`/api/events` 与 `/api/settings` 可读写；`npm run verify:api` 覆盖 CRUD/校验/提醒/滚动
- [x] 按固定命令拉取 liquid-glass（`npx shadcn@4.24.1 add https://liquidglass.onemorethink.dev/r/liquid-glass.json`）
- [x] GlassProvider + 设置页六个参数滑块，拖动后导航/按钮/卡片/对话框实时变化（WebGL 重绘）
- [x] 首页列表 + 详情跳秒倒计时；新建/编辑/删除
- [x] 底部居中玻璃导航，三个页面切换
- [x] 页面打开期间通知提醒，写 `remindedAt`；拒绝权限降级为页面内提示

第二阶段（增强）：
- [x] 重复事件滚动（年/月/周，含农历周期，服务端完成）
- [x] 置顶排序、搜索框、分类筛选条
- [x] 农历支持（`lunar-javascript` + 公历/农历切换）
- [x] 分钟级提醒快捷选项（5 分钟 / 15 分钟 / 1 小时 / 1 天）与自定义 1–10080 分钟
- [x] 触觉反馈（`@mxerf/tappt` + 设置页开关 + attach）
- [x] 日历视图与按日筛选
- [x] 背景光斑与倒计时数字过渡特效
- [x] 事件导入/导出 JSON

第三阶段（未做，接口已预留）：
- PWA manifest + Service Worker + Web Push（VAPID）
- Capacitor 接入与 Android 签名 APK；CORS 白名单位置在 `server/index.ts`
- 离线内嵌 Node 运行时评估
- 多语言、只读分享链接、可选云同步

## 打包预留接口

- 前端 API base 一律走 `import.meta.env.VITE_API_BASE ?? ''`（`src/config/api.ts`），没有硬编码 `localhost:3000`。
- 资源路径为相对路径；Vite `base` 保持默认 `'/'`；不写绝对域名。
- `server/index.ts` 预留 CORS 中间件位置并注释「打 APK 时在此加白名单」，当前同源不开启。
- 网页代码不直接访问 `Capacitor.Plugins` 或 `window.android`；全部原生能力经 `src/native/NativeBridge.ts` 与 `useHaptic.ts` 收敛。
- `vite build` 产物在 `dist/`，可被 Capacitor 的 `webDir` 直接识别，不依赖 Node 运行时。
- 前端不使用打包专有 API；Notification / Vibration / Web Share / BroadcastChannel / Web Audio 使用前均特性检测。

## 验证记录（本次实现）

- `npm run typecheck`：前后端 TypeScript 均通过。
- `npm run build`：通过（Vite 6 产物 `dist/`，服务端产物 `dist-server/`）。
- `npm run verify:api`：`validation / rolling + non-repeat expiry / remind idempotency / import dedupe` 全部通过；覆盖公历年/月/周与农历年/月的锚点滚动、非重复到期写 `remindedAt`、提醒领取幂等、导入去重。
- 浏览器自动化（桌面 1280×800、移动 390×844，Chromium/Edge）：
  - 首屏默认 `Notification.permission === 'default'` 且弹出引导；真实点击「开启通知」后权限状态改变、引导关闭、给出降级提示；设置页同步显示「已拒绝，请在浏览器设置中开启」。
  - 新建/编辑/删除事件、农历创建、搜索、分类、日历按日筛选、导入 JSON、导出 JSON 均验证。
  - 到期前 `remindedAt` 写入；到期滚动后 `targetDate` 进入下一周期且 `remindedAt=null`，列表刷新。
  - 滑块从 1.5 调到 1.75 时 CSS 变量更新、SQLite 持久化，底部导航 WebGL 画布哈希变化（证明引擎实时重绘）。
  - 双标签页通过 BroadcastChannel 同步：标签页 A 新建后，标签页 B 自动出现新事件。
  - 移动 390×844：`scrollWidth === 390`（无横向溢出）、底部导航宽 358 高 56 距底 22px、单列 358px 卡片、倒计时四个数字块完整容纳 3 位天数；桌面 1280×900：内容 960px 居中、两列 440px 卡片、导航宽 420px。

## 已知取舍与限制

- 提醒只在页面打开期间可靠；关闭页面后的推送属于第三阶段 Web Push。
- `liquid-glass` 没有独立 thickness uniform，厚度映射为 `bendDepth`（折射带深度），已在 `glass-runtime.ts` 注明。
- 农历闰月输入未单独暴露：`lunarDate` 使用 `YYYY-MM-DD` 正月份表示；如需闰月可在后续扩展格式与表单。
- 非重复事件的提前提醒写 `remindedAt` 后，到期瞬间的「已到期」提示只在页面仍打开时触发；刷新后不会再次提示（符合防重目标）。
- `EventFormDialog` 内为保持玻璃嵌套 ≤ 2 层，日期类型/提醒快捷选项使用普通按钮与原生输入，不再嵌 `GlassCard`。
- 本次未假定任何公网部署环境；生产 HTTPS、CORS 白名单与 Capacitor 注入留待第三阶段按部署方式确认。

## 许可

- 液态玻璃组件：[bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass)，MIT。
- 其余项目代码为本次实现。
