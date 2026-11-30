#!/usr/bin/env node
/**
 * 校验运行配置里的密钥不是示例配置里的占位值。
 *
 * 为什么需要：server/config.json 不在库里，换机器、重构、重建工作区时很容易缺失，
 * 此时构建会退回 server/config.example.json —— 那份配置的 jwtSecret 是公开字符串，
 * 部署上去等于没有鉴权（任何人都能伪造登录令牌）。
 *
 * 用法：node scripts/check-config.mjs <config.json>
 */
import { readFileSync } from 'node:fs'

const out = (text) => process.stdout.write(`${text}\n`)
const err = (text) => process.stderr.write(`${text}\n`)

const file = process.argv[2]
if (!file) {
  err('用法：node scripts/check-config.mjs <config.json>')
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

// 密钥可以不填：由环境变量注入；填了就不能是占位值
if (typeof config.jwtSecret === 'string' && config.jwtSecret.includes('换成')) {
  problems.push('jwtSecret 仍是示例配置里的占位值')
}
// AI Key 可以不填：由环境变量 DEEPSEEP_KEY 注入；填了就不能是占位值
if (typeof config.aiApiKey === 'string' && config.aiApiKey.includes('换成')) {
  problems.push('aiApiKey 仍是示例配置里的占位值')
}

// 示例配置里的假哈希与占位明文口令
const EXAMPLE_HASH = 'scrypt$16384$c2FsdA==$aGFzaA=='
for (const user of config.users ?? []) {
  if (typeof user.password === 'string' && user.password.includes('改成')) {
    problems.push(`用户 ${user.username} 的 password 仍是示例配置里的占位值`)
  }
  if (user.password === EXAMPLE_HASH) {
    problems.push(`用户 ${user.username} 的 password 用的是示例配置里公开的值，等于没有口令保护`)
  }
  if (user.passwordHash === EXAMPLE_HASH) {
    problems.push(`用户 ${user.username} 的 passwordHash 是示例配置里的假哈希`)
  }
}

if (problems.length > 0) {
  err('❌ 配置校验未通过：')
  for (const problem of problems) {
    err(`   - ${problem}`)
  }
  err('   请填写 server/config.json 后重新构建。占位密钥部署后等于没有鉴权。')
  process.exit(1)
}

out('✅ 配置校验通过')
