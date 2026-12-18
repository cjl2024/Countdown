import fs from 'node:fs'
import path from 'node:path'
import express, { type NextFunction, type Request, type Response } from 'express'
import { closeDb, dbPath } from './db.js'
import { eventsRouter } from './routes/events.js'
import { settingsRouter } from './routes/settings.js'

const app = express()
app.disable('x-powered-by')
app.use(express.json({ limit: '1mb' }))

// CORS 预留：打 APK 时在此加白名单（例如 Capacitor 的 https://localhost 或自定义 scheme）。
// 当前网页与 API 同源，默认不开启跨域；启用时只允许明确列出的 origin，不使用 *。
// app.use((req, res, next) => { ... })

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    app: 'com.glasscountdown',
    database: dbPath,
    time: new Date().toISOString(),
  })
})
app.use('/api/events', eventsRouter)
app.use('/api/settings', settingsRouter)

// API 的未知路径返回 JSON 404，而不是 SPA 首页。
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API 路径不存在' })
})

// 生产：Express 托管 vite build 产物 dist/；开发：Vite 代理 /api 到本进程。
const projectRoot = process.cwd()
const distDir = path.join(projectRoot, 'dist')
const indexHtml = path.join(distDir, 'index.html')
// 始终挂载静态目录：即使服务先于构建启动，构建完成后也能立即托管新资源（express.static 对不存在的目录会 next）。
app.use(express.static(distDir, { index: false, maxAge: '1h' }))

// 轻量 SPA 回退：仅对非 /api 的 GET/HEAD 且请求 HTML 时返回 index.html。
app.use((req: Request, res: Response, next: NextFunction) => {
  if ((req.method === 'GET' || req.method === 'HEAD') && !req.path.startsWith('/api') && fs.existsSync(indexHtml)) {
    if (req.accepts('html')) {
      res.sendFile(indexHtml)
      return
    }
  }
  next()
})

app.use((_req, res) => {
  res.status(404).type('text/plain').send('Not found')
})

// 统一错误处理：JSON 解析错误返回 400，其余返回 500，避免把堆栈泄露给客户端。
app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof SyntaxError && 'status' in error && (error as { status?: number }).status === 400) {
    res.status(400).json({ error: '请求体不是合法的 JSON' })
    return
  }
  console.error('[server] unhandled error', error)
  res.status(500).json({ error: '服务器内部错误' })
})

const port = Number(process.env.PORT) || 3000
const host = process.env.HOST || '127.0.0.1'
const server = app.listen(port, host, () => {
  console.log(`[com.glasscountdown] API ready at http://${host}:${port} (db: ${dbPath})`)
})

function shutdown(signal: string) {
  console.log(`[com.glasscountdown] ${signal} received, shutting down`)
  server.close(() => {
    closeDb()
    process.exit(0)
  })
  // 兜底：连接迟迟不关时 3 秒后退出。
  setTimeout(() => process.exit(0), 3000).unref()
}
process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))

export default app
