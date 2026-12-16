import type { FastifyInstance } from 'fastify'
import type { Config } from '../config.js'
import { requireAuth } from '../auth.js'
import type { Database, SessionSummary } from '../db.js'

/** 会话请求体：前端的 Session 结构，其余字段原样保留 */
export type SessionBody = SessionSummary & Record<string, unknown>

/** 校验会话请求体；字段缺失或类型不对返回 null */
export const readSessionBody = (body: unknown): SessionBody | null => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return null
  }
  const raw = body as Record<string, unknown>
  const { id, title, createdAt, updatedAt } = raw
  if (typeof id !== 'string' || id === '') {
    return null
  }
  if (typeof createdAt !== 'number' || !Number.isFinite(createdAt)) {
    return null
  }
  if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)) {
    return null
  }
  return {
    ...raw,
    id,
    title: typeof title === 'string' ? title : '',
    createdAt,
    updatedAt,
    pinned: raw.pinned === true,
  }
}

export const registerSessionRoutes = (app: FastifyInstance, config: Config, db: Database): void => {
  const auth = { preHandler: requireAuth(config) }

  /** 会话列表，按更新时间倒序 */
  app.get('/api/sessions', auth, async (request) => db.listSessions(request.user.username))

  /** 搜索对话：标题与消息内容，最多返回 10 条 */
  app.get<{ Querystring: { q?: string } }>('/api/search', auth, async (request) => {
    const query = typeof request.query.q === 'string' ? request.query.q : ''
    return { results: query.trim() ? db.searchSessions(request.user.username, query) : [] }
  })

  /** 完整会话 */
  app.get<{ Params: { id: string } }>('/api/sessions/:id', auth, async (request, reply) => {
    const stored = db.getSession(request.user.username, request.params.id)
    if (!stored) {
      return reply.code(404).send({ error: { message: '会话不存在' } })
    }
    return stored.payload
  })

  /** 新建会话 */
  app.post('/api/sessions', auth, async (request, reply) => {
    const session = readSessionBody(request.body)
    if (!session) {
      return reply.code(400).send({ error: { message: '会话数据不完整' } })
    }
    db.putSession(request.user.username, session, session)
    return reply.code(201).send({ id: session.id })
  })

  /** 整份覆盖写：所有变更即时同步，以及每次 AI 回复后的同步都走这里 */
  app.put<{ Params: { id: string } }>('/api/sessions/:id', auth, async (request, reply) => {
    const session = readSessionBody(request.body)
    if (!session) {
      return reply.code(400).send({ error: { message: '会话数据不完整' } })
    }
    if (session.id !== request.params.id) {
      return reply.code(400).send({ error: { message: '会话 id 与路径不一致' } })
    }
    db.putSession(request.user.username, session, session)
    return reply.send({ updatedAt: session.updatedAt })
  })

  /** 只改列表元数据：标题与置顶状态 */
  app.patch<{ Params: { id: string } }>('/api/sessions/:id', auth, async (request, reply) => {
    const body = (request.body ?? {}) as Record<string, unknown>
    const changed: { title?: string; pinned?: boolean } = {}
    if (typeof body.title === 'string') {
      const title = body.title
      if (!db.renameSession(request.user.username, request.params.id, title)) {
        return reply.code(404).send({ error: { message: '会话不存在' } })
      }
      changed.title = title
    }
    if (typeof body.pinned === 'boolean') {
      const pinned = body.pinned
      if (!db.setSessionPinned(request.user.username, request.params.id, pinned)) {
        return reply.code(404).send({ error: { message: '会话不存在' } })
      }
      changed.pinned = pinned
    }
    if (Object.keys(changed).length === 0) {
      return reply.code(400).send({ error: { message: '没有可更新的字段' } })
    }
    return reply.send(changed)
  })

  /** 删除单个会话 */
  app.delete<{ Params: { id: string } }>('/api/sessions/:id', auth, async (request, reply) => {
    const deleted = db.deleteSession(request.user.username, request.params.id)
    if (!deleted) {
      return reply.code(404).send({ error: { message: '会话不存在' } })
    }
    return reply.code(204).send()
  })

  /** 清空该用户的全部会话 */
  app.delete('/api/sessions', auth, async (request, reply) => {
    db.deleteAllSessions(request.user.username)
    return reply.code(204).send()
  })
}
