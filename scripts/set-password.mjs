#!/usr/bin/env node
/**
 * 把口令写进配置：算成 scrypt 哈希后替换目标用户的明文口令。
 * 参数与 server/src/auth.ts 的 hashPassword 一致，哈希可被服务端直接校验。
 *
 * 用法：node set-password.mjs <config.json> <口令> [用户名]
 */
import { randomBytes, scryptSync } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

const SCRYPT_N = 16384
const SCRYPT_KEYLEN = 64

const file = process.argv[2]
const password = process.argv[3]
const username = process.argv[4]

if (!file || !password) {
  process.stderr.write('用法：node set-password.mjs <config.json> <口令> [用户名]\n')
  process.exit(2)
}

const config = JSON.parse(readFileSync(file, 'utf8'))

// 账号写死一组：配置里没有就补一个默认账号
const users = Array.isArray(config.users) && config.users.length > 0 ? config.users : []
if (users.length === 0) {
  users.push({ username: username ?? 'admin' })
}

const user = username ? users.find((item) => item.username === username) : users[0]
if (!user) {
  process.stderr.write(`❌ 配置里没有用户：${username}\n`)
  process.exit(1)
}

const salt = randomBytes(16)
const hash = scryptSync(password, salt, SCRYPT_KEYLEN, { N: SCRYPT_N })
user.passwordHash = `scrypt$${SCRYPT_N}$${salt.toString('base64')}$${hash.toString('base64')}`
delete user.password

config.users = users
writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`)
process.stdout.write(`已写入用户 ${user.username} 的口令哈希\n`)
