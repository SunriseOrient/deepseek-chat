#!/usr/bin/env node
/**
 * 校验最终配置里的密钥与账号都是真值。
 *
 * 部署环节跑这一步：打包阶段的配置里是占位值，属于正常状态；真值由部署机注入后
 * 才检查。这里拦的是「占位值上线」——jwtSecret 与口令都是公开的，等于没有鉴权。
 *
 * 用法：node check-config.mjs <config.json>
 */
import { readFileSync } from 'node:fs'

const out = (text) => process.stdout.write(`${text}\n`)
const err = (text) => process.stderr.write(`${text}\n`)

const file = process.argv[2]
if (!file) {
  err('用法：node check-config.mjs <config.json>')
  process.exit(2)
}

let config
try {
  config = JSON.parse(readFileSync(file, 'utf8'))
} catch (error) {
  err(`❌ 读取配置失败：${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
}

const problems = []
const isPlaceholder = (value) =>
  typeof value !== 'string' || value.trim() === '' || value.includes('换成')

if (isPlaceholder(config.jwtSecret)) {
  problems.push('jwtSecret 缺失或仍是占位值')
}
if (isPlaceholder(config.aiApiKey)) {
  problems.push('aiApiKey 缺失或仍是占位值')
}

// 示例配置里的假哈希与占位明文口令
const EXAMPLE_HASH = 'scrypt$16384$c2FsdA==$aGFzaA=='
if (!Array.isArray(config.users) || config.users.length === 0) {
  problems.push('users 为空，没有可用账号')
} else {
  for (const user of config.users) {
    if (typeof user.password === 'string' && user.password.includes('改成')) {
      problems.push(`用户 ${user.username} 的 password 仍是占位值`)
    }
    if (user.password === EXAMPLE_HASH) {
      problems.push(`用户 ${user.username} 的 password 用的是示例配置里公开的值`)
    }
    if (user.passwordHash === EXAMPLE_HASH) {
      problems.push(`用户 ${user.username} 的 passwordHash 是示例配置里的假哈希`)
    }
    if (!user.password && !user.passwordHash) {
      problems.push(`用户 ${user.username} 没有 password 或 passwordHash`)
    }
  }
}

if (problems.length > 0) {
  err('❌ 配置校验未通过：')
  for (const problem of problems) {
    err(`   - ${problem}`)
  }
  err('   请设置环境变量 DEEPSEEP_KEY / JWT_SECRET / CHAT_USERS 后重新部署。')
  process.exit(1)
}

out('✅ 配置校验通过')
