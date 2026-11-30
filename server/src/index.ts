import { existsSync } from 'node:fs'
import Fastify from 'fastify'
import fastifyStatic from '@fastify/static'
import { loadConfig } from './config.js'
import { Database } from './db.js'
import { registerAuthRoutes } from './routes/auth.js'
import { registerFileRoutes } from './routes/files.js'
import { registerHistoryRoutes } from './routes/history.js'
import { registerSessionRoutes } from './routes/sessions.js'

/** 附件与归档上传的单次体积上限 */
const BODY_LIMIT = 64 * 1024 * 1024

const config = loadConfig()
const db = new Database(config.databasePath)

const app = Fastify({
  logger: true,
  bodyLimit: BODY_LIMIT,
})

/** 附件原件以原始字节上传，这里按二进制解析请求体 */
app.addContentTypeParser(
  'application/octet-stream',
  { parseAs: 'buffer' },
  (_request, body, done) => {
    done(null, body)
  }
)

/** 历史导入按 NDJSON 分批提交，这里按文本解析请求体 */
app.addContentTypeParser(
  'application/x-ndjson',
  { parseAs: 'string' },
  (_request, body, done) => {
    done(null, body)
  }
)

registerAuthRoutes(app, config)
registerSessionRoutes(app, config, db)
registerFileRoutes(app, config, db)
registerHistoryRoutes(app, config, db)

app.get('/api/health', async () => ({ ok: true }))

// 前端产物存在时同源托管；单页应用的前端路由回落到 index.html
const staticRoot = config.staticDir
const hasStatic = Boolean(staticRoot && existsSync(staticRoot))
if (staticRoot && hasStatic) {
  await app.register(fastifyStatic, { root: staticRoot, prefix: '/' })
}

app.setNotFoundHandler((request, reply) => {
  if (request.url.startsWith('/api')) {
    return reply.code(404).send({ error: { message: '接口不存在' } })
  }
  if (hasStatic) {
    return reply.sendFile('index.html')
  }
  return reply.code(404).send({ error: { message: '前端产物不存在，请先执行 npm run build' } })
})

const shutdown = async (): Promise<void> => {
  await app.close()
  db.close()
  process.exit(0)
}

process.on('SIGINT', () => {
  void shutdown()
})
process.on('SIGTERM', () => {
  void shutdown()
})

try {
  const address = await app.listen({ host: config.host, port: config.port })
  app.log.info(
    `页面与接口同源：${address}（/api/* 走后端，其余路径回落到前端页面${hasStatic ? '' : '，前端产物缺失'}）`
  )
} catch (error) {
  app.log.error(error)
  process.exit(1)
}
