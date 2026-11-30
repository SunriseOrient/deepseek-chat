#!/usr/bin/env node
/**
 * 把环境变量里的密钥与账号写进配置。
 * 构建时与部署时都跑这一份：环境变量有值就写入，没有就保持配置原样。
 *
 * 用法：node apply-secrets.mjs <config.json>
 */
import { readFileSync, writeFileSync } from 'node:fs'

const out = (text) => process.stdout.write(`${text}\n`)
const err = (text) => process.stderr.write(`${text}\n`)

const file = process.argv[2]
if (!file) {
  err('用法：node apply-secrets.mjs <config.json>')
  process.exit(2)
}

const config = JSON.parse(readFileSync(file, 'utf8'))
const env = (name) => (process.env[name] ?? '').trim()

const apiKey = env('DEEPSEEP_KEY') || env('DEEPSEEK_KEY')
if (apiKey) {
  config.aiApiKey = apiKey
  out('已写入环境变量 DEEPSEEP_KEY')
}

const jwtSecret = env('JWT_SECRET')
if (jwtSecret) {
  config.jwtSecret = jwtSecret
  out('已写入环境变量 JWT_SECRET')
}

// 账号用 JSON 数组传入，便于在 CI 里配置多个账号
const users = env('CHAT_USERS')
if (users) {
  try {
    config.users = JSON.parse(users)
    out(`已写入环境变量 CHAT_USERS（${config.users.length} 个账号）`)
  } catch (error) {
    err(`❌ CHAT_USERS 不是合法的 JSON：${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
}

writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`)
