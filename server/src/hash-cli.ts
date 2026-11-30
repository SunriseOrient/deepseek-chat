import { hashPassword } from './auth.js'

/** 生成写进配置文件的 scrypt 口令哈希：npm run server:hash <口令> */
const password = process.argv[2]
if (!password) {
  process.stdout.write('用法：npm run server:hash <口令>\n')
  process.exit(1)
}
process.stdout.write(`${hashPassword(password)}\n`)
