import type { FastifyInstance } from 'fastify'
import type { Config } from '../config.js'
import { requireAuth } from '../auth.js'
import type { Database } from '../db.js'
import { readSessionBody } from './sessions.js'

export const registerHistoryRoutes = (
  app: FastifyInstance,
  config: Config,
  db: Database
): void => {
  const auth = { preHandler: requireAuth(config) }

  /**
   * 导入第 1 步：分批把会话写入暂存区。
   * 请求体是 NDJSON（每行一个会话），历史很大时可以分多次提交。
   */
  app.post('/api/history/staging', auth, async (request, reply) => {
    if (typeof request.body !== 'string') {
      return reply.code(400).send({ error: { message: '请求体格式不正确' } })
    }
    const sessions = []
    for (const line of request.body.split('\n')) {
      if (line.trim() === '') {
        continue
      }
      let parsed: unknown
      try {
        parsed = JSON.parse(line)
      } catch {
        return reply.code(400).send({ error: { message: '归档中存在无法解析的会话' } })
      }
      const session = readSessionBody(parsed)
      if (!session) {
        return reply.code(400).send({ error: { message: '归档中存在无法解析的会话' } })
      }
      sessions.push({ session, payload: session })
    }
    const written = db.putStagingSessions(request.user.username, sessions)
    return reply.send({ written })
  })

  /** 导入第 2 步：用暂存区原子替换该用户的全部会话，并清理无引用的附件 */
  app.post('/api/history/replace', auth, async (request) => {
    const sessions = db.commitStaging(request.user.username)
    return { sessions }
  })

  /** 取消导入：丢弃暂存区，正式数据不变 */
  app.delete('/api/history/staging', auth, async (request, reply) => {
    db.clearStaging(request.user.username)
    return reply.code(204).send()
  })
}
