import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * 服务端配置。账号写死在配置文件里，不开放注册。
 * 配置文件位于 server/config.json（不入库），模板见 server/config.example.json。
 */

/** 配置文件里的单个账号 */
export type ConfigUser = {
  username: string
  /** 明文口令，与 passwordHash 二选一 */
  password?: string
  /** scrypt 派生串，格式 scrypt$N$salt$hash */
  passwordHash?: string
  /** 覆盖全局 AI Key，实现按用户分配 Key */
  aiApiKey?: string
}

export type Config = {
  host: string
  port: number
  /** JWT 签名密钥；更换后所有已下发的登录令牌立即失效 */
  jwtSecret: string
  /** 登录令牌有效期（天） */
  jwtTtlDays: number
  /** AI 服务地址，登录后随 AI Key 一起下发 */
  aiApiOrigin: string
  /** 全局 AI Key，登录后下发到浏览器内存 */
  aiApiKey: string
  users: ConfigUser[]
  /** SQLite 数据库文件路径 */
  databasePath: string
  /** 前端产物目录；存在时由后端同源托管 */
  staticDir: string | null
}

/**
 * 运行根目录：
 * - 源码运行（server/src/）与 tsc 编译（server/dist-server/）：模块目录的上一级，即 server/
 * - 打包后的单文件产物（release/index.js）：构建产物自身所在目录，由构建脚本注入 CHAT_DEMO_HOME
 */
export const runtimeDir = process.env.CHAT_DEMO_HOME
  ? path.resolve(process.env.CHAT_DEMO_HOME)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const configPath = path.join(runtimeDir, 'config.json')

/**
 * 前端产物目录：优先 runtimeDir/dist（独立部署），其次 runtimeDir/../dist（源码仓库）。
 * 两者都不存在时回落到 runtimeDir/../dist，报错信息里能看到期望的路径。
 */
const defaultStaticDir = (): string => {
  const local = path.resolve(runtimeDir, 'dist')
  return existsSync(local) ? local : path.resolve(runtimeDir, '..', 'dist')
}

const fail = (message: string): never => {
  throw new Error(`服务端配置有误（${configPath}）：${message}`)
}

const readString = (value: unknown, field: string, fallback?: string): string => {
  if (typeof value === 'string' && value.trim() !== '') {
    return value
  }
  if (fallback !== undefined) {
    return fallback
  }
  return fail(`${field} 必须是非空字符串`)
}

const readNumber = (value: unknown, field: string, fallback?: number): number => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }
  if (fallback !== undefined) {
    return fallback
  }
  return fail(`${field} 必须是数字`)
}

const readUsers = (value: unknown): ConfigUser[] => {
  if (!Array.isArray(value) || value.length === 0) {
    return fail('users 必须是非空数组')
  }
  const names = new Set<string>()
  return value.map((raw, index) => {
    if (typeof raw !== 'object' || raw === null) {
      return fail(`users[${index}] 必须是对象`)
    }
    const user = raw as Record<string, unknown>
    const username = readString(user.username, `users[${index}].username`).trim()
    if (names.has(username)) {
      return fail(`用户名重复：${username}`)
    }
    names.add(username)
    const password =
      typeof user.password === 'string' && user.password !== '' ? user.password : undefined
    const passwordHash =
      typeof user.passwordHash === 'string' && user.passwordHash !== ''
        ? user.passwordHash
        : undefined
    if (!password && !passwordHash) {
      return fail(`users[${index}] 需要 password 或 passwordHash`)
    }
    const aiApiKey =
      typeof user.aiApiKey === 'string' && user.aiApiKey !== '' ? user.aiApiKey : undefined
    return { username, password, passwordHash, aiApiKey }
  })
}

/**
 * 密钥读取：优先取环境变量（CI/Jenkins 的全局变量注入），其次取配置文件。
 * 两处都没有就报错，避免把占位值发到线上。
 */
const readSecret = (envNames: string[], field: string, value: unknown): string => {
  for (const name of envNames) {
    const fromEnv = (process.env[name] ?? '').trim()
    if (fromEnv) {
      return fromEnv
    }
  }
  if (typeof value === 'string' && value.trim() !== '') {
    return value
  }
  return fail(`缺少 ${field}：请设置环境变量 ${envNames[0]}，或在配置里填写 ${field}`)
}

/** 读取并校验配置文件；任何字段缺失都直接退出，不做默认值兜底 */
export const loadConfig = (): Config => {
  let raw: string
  try {
    raw = readFileSync(configPath, 'utf8')
  } catch {
    return fail(
      '配置文件不存在，请复制 server/config.example.json 为 server/config.json 并填写后重试'
    )
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    return fail(`不是合法的 JSON：${error instanceof Error ? error.message : String(error)}`)
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return fail('根节点必须是对象')
  }
  const source = parsed as Record<string, unknown>
  const staticDirRaw = source.staticDir
  // 容器部署时端口映射依赖 0.0.0.0，允许用环境变量覆盖监听地址
  const envPort = process.env.CHAT_DEMO_PORT
  const port = envPort ? Number(envPort) : readNumber(source.port, 'port', 8091)
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    return fail(`端口不合法：${envPort ?? String(port)}`)
  }
  return {
    host: process.env.CHAT_DEMO_HOST ?? readString(source.host, 'host', '127.0.0.1'),
    port,
    jwtSecret: readSecret(['JWT_SECRET'], 'jwtSecret', source.jwtSecret),
    jwtTtlDays: readNumber(source.jwtTtlDays, 'jwtTtlDays', 30),
    aiApiOrigin: readString(source.aiApiOrigin, 'aiApiOrigin', 'https://api.deepseek.com').replace(
      /\/+$/,
      ''
    ),
    aiApiKey: readSecret(['DEEPSEEP_KEY', 'DEEPSEEK_KEY'], 'aiApiKey', source.aiApiKey),
    users: readUsers(source.users),
    // 相对路径按运行根目录解析，与启动时的工作目录无关
    databasePath: path.resolve(
      runtimeDir,
      readString(source.databasePath, 'databasePath', path.join('data', 'chat.db'))
    ),
    staticDir:
      typeof staticDirRaw === 'string' && staticDirRaw.trim() !== ''
        ? path.resolve(runtimeDir, staticDirRaw)
        : defaultStaticDir(),
  }
}
