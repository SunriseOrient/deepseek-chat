import type { FastifyInstance } from 'fastify'
import type { Config } from '../config.js'
import {
  findUser,
  requireAuth,
  resolveAiKey,
  signToken,
  tokenExpiresAt,
  verifyPassword,
} from '../auth.js'

type LoginBody = {
  username?: string
  password?: string
}

export const registerAuthRoutes = (app: FastifyInstance, config: Config): void => {
  /**
   * 登录：校验配置里的账号，返回登录令牌与 AI 会话密钥。
   * AI Key 只在响应里出现一次，浏览器拿到后只放内存，不落地。
   */
  app.post('/api/auth/login', async (request, reply) => {
    const body = (request.body ?? {}) as LoginBody
    const username = typeof body.username === 'string' ? body.username.trim() : ''
    const password = typeof body.password === 'string' ? body.password : ''
    const user = username ? findUser(config, username) : null
    if (!user || !verifyPassword(password, user)) {
      return reply.code(401).send({ error: { message: '用户名或密码错误' } })
    }
    const token = signToken(user.username, config)
    return reply.send({
      token,
      username: user.username,
      expiresAt: tokenExpiresAt(token),
      aiKey: resolveAiKey(config, user.username),
      aiOrigin: config.aiApiOrigin,
    })
  })

  /**
   * 用登录令牌换回会话信息：刷新页面后据此把 AI Key 重新灌进内存。
   */
  app.get('/api/auth/session', { preHandler: requireAuth(config) }, async (request) => {
    const header = request.headers.authorization ?? ''
    const token = header.startsWith('Bearer ') ? header.slice(7) : ''
    return {
      username: request.user.username,
      expiresAt: tokenExpiresAt(token),
      aiKey: resolveAiKey(config, request.user.username),
      aiOrigin: config.aiApiOrigin,
    }
  })

  /** 退出登录：令牌本身无状态，前端删除即可 */
  app.post('/api/auth/logout', { preHandler: requireAuth(config) }, async (_request, reply) =>
    reply.code(204).send()
  )
}
