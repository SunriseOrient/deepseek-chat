import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import jwt from 'jsonwebtoken'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { Config, ConfigUser } from './config.js'

/** 登录令牌载荷 */
export type TokenPayload = {
  /** 用户名 */
  sub: string
}

declare module 'fastify' {
  interface FastifyRequest {
    /** 鉴权中间件写入的当前用户 */
    user: { username: string }
  }
}

const SCRYPT_N = 16384
const SCRYPT_KEYLEN = 64

/** 生成口令哈希，写入配置文件的是 scrypt$N$salt$hash */
export const hashPassword = (password: string): string => {
  const salt = randomBytes(16)
  const hash = scryptSync(password, salt, SCRYPT_KEYLEN, { N: SCRYPT_N })
  return `scrypt$${SCRYPT_N}$${salt.toString('base64')}$${hash.toString('base64')}`
}

/** 校验口令；配置里写明文或 scrypt 哈希都支持 */
export const verifyPassword = (password: string, user: ConfigUser): boolean => {
  if (user.passwordHash) {
    const parts = user.passwordHash.split('$')
    if (parts.length !== 4 || parts[0] !== 'scrypt') {
      return false
    }
    const cost = Number(parts[1])
    const salt = Buffer.from(parts[2], 'base64')
    const expected = Buffer.from(parts[3], 'base64')
    if (!Number.isFinite(cost) || cost <= 0 || expected.length === 0) {
      return false
    }
    const actual = scryptSync(password, salt, expected.length, { N: cost })
    return timingSafeEqual(actual, expected)
  }
  if (user.password === undefined) {
    return false
  }
  // 长度不同的口令先摘要成等长再比较，避免 timingSafeEqual 抛错
  const given = createHash('sha256').update(password).digest()
  const stored = createHash('sha256').update(user.password).digest()
  return timingSafeEqual(given, stored)
}

/** 签发登录令牌，有效期由配置给出 */
export const signToken = (username: string, config: Config): string =>
  jwt.sign({ sub: username } satisfies TokenPayload, config.jwtSecret, {
    expiresIn: `${config.jwtTtlDays}d`,
  })

/** 校验登录令牌，失败返回 null */
export const verifyToken = (token: string, config: Config): TokenPayload | null => {
  try {
    const payload = jwt.verify(token, config.jwtSecret)
    if (typeof payload === 'string' || typeof payload.sub !== 'string') {
      return null
    }
    return { sub: payload.sub }
  } catch {
    return null
  }
}

/** 读出令牌的过期时间（毫秒时间戳）；无法解析返回 null */
export const tokenExpiresAt = (token: string): number | null => {
  try {
    const payload = jwt.decode(token)
    if (!payload || typeof payload === 'string' || typeof payload.exp !== 'number') {
      return null
    }
    return payload.exp * 1000
  } catch {
    return null
  }
}

/** 查找账号；用户名不存在返回 null。配置里只有一个账号 */
export const findUser = (config: Config, username: string): ConfigUser | null =>
  config.user.username === username ? config.user : null

/** 该用户实际使用的 AI Key：账号级配置优先于全局 */
export const resolveAiKey = (config: Config, username: string): string =>
  findUser(config, username)?.aiApiKey ?? config.aiApiKey

/** 鉴权前置钩子：令牌缺失或无效时直接 401 */
export const requireAuth = (config: Config) =>
  async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const header = request.headers.authorization
    const token = header?.startsWith('Bearer ') ? header.slice(7) : ''
    const payload = token ? verifyToken(token, config) : null
    if (!payload) {
      await reply.code(401).send({ error: { message: '登录已失效，请重新登录' } })
      return
    }
    if (!findUser(config, payload.sub)) {
      await reply.code(401).send({ error: { message: '账号不存在' } })
      return
    }
    request.user = { username: payload.sub }
  }
