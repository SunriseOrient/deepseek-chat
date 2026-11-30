#!/usr/bin/env node
/**
 * 一体化发布构建：前端页面与后端接口打进同一个进程、共用同一个端口。
 *
 * 产物布局：
 *   release/
 *     index.js      单文件服务端（依赖已内联），node release/index.js 即可启动
 *     config.json   运行配置（从 server/config.json 复制，缺失时用示例配置）
 *     dist/         前端静态资源
 *     data/         SQLite 数据目录（首次启动自动创建）
 *
 * 启动后：/ 打开页面，/api/* 走后端，其余路径回落到前端页面。
 */
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const releaseDir = path.join(root, 'release')

const log = (message) => {
  process.stdout.write(`[build-release] ${message}\n`)
}

/** 密钥由环境变量提供：CI（Jenkins）全局变量注入，本地可用同名变量临时覆盖 */
const readEnv = (...names) => {
  for (const name of names) {
    const value = (process.env[name] ?? '').trim()
    if (value) {
      return value
    }
  }
  return ''
}

const envApiKey = readEnv('DEEPSEEP_KEY', 'DEEPSEEK_KEY')
const envJwtSecret = readEnv('JWT_SECRET')

// CI 里没拿到密钥就直接失败，免得产物带着错的密钥部署上去
if (process.env.CI) {
  const missing = []
  if (!envApiKey) {
    missing.push('DEEPSEEP_KEY')
  }
  if (!envJwtSecret) {
    missing.push('JWT_SECRET')
  }
  if (missing.length > 0) {
    log(`错误：CI 环境未设置 ${missing.join('、')}，构建终止`)
    process.exit(1)
  }
}

/** 1. 构建前端静态资源到 dist/ */
const buildFrontend = () => {
  log('构建前端…')
  const cli = path.join(root, 'node_modules', '@rspack', 'cli', 'bin', 'rspack.js')
  execFileSync(process.execPath, [cli, 'build', '-c', 'rspack.config.ts'], {
    cwd: root,
    env: { ...process.env, NODE_ENV: 'production' },
    stdio: 'inherit',
  })
}

/**
 * 2. 打包服务端为单文件。
 * 依赖一并内联，产物不依赖 node_modules；CHAT_DEMO_HOME 在启动时指向产物目录，
 * 让配置、静态资源与数据库都按产物位置解析。
 */
const buildServer = async () => {
  log('打包服务端…')
  await build({
    entryPoints: [path.join(root, 'server', 'src', 'index.ts')],
    outfile: path.join(releaseDir, 'index.js'),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    banner: {
      js: [
        "import { createRequire } from 'node:module'",
        'const require = createRequire(import.meta.url)',
        'process.env.CHAT_DEMO_HOME ??= import.meta.dirname',
      ].join('\n'),
    },
    logLevel: 'warning',
  })
}

/** 3. 组装运行配置：静态资源固定指向产物内的 dist/ */
const writeConfig = () => {
  const example = path.join(root, 'server', 'config.example.json')
  const source = path.join(root, 'server', 'config.json')
  const from = existsSync(source) ? source : example
  if (!existsSync(source)) {
    log('警告：server/config.json 不存在，已用 server/config.example.json 生成')
    log('警告：该配置的 jwtSecret 与 aiApiKey 是占位值，仅供本地调试，不可用于部署')
  }
  const config = JSON.parse(readFileSync(from, 'utf8'))
  // 产物的前端资源固定在 release/dist，相对运行根目录解析
  config.staticDir = 'dist'
  // 密钥由 CI（Jenkins）的全局变量注入，构建时写进产物配置，代码库里不留
  if (envApiKey) {
    config.aiApiKey = envApiKey
    log('已注入环境变量 DEEPSEEP_KEY')
  } else {
    log('警告：环境变量 DEEPSEEP_KEY 未设置，产物里的 AI Key 取自配置文件')
  }
  if (envJwtSecret) {
    config.jwtSecret = envJwtSecret
    log('已注入环境变量 JWT_SECRET')
  } else {
    log('警告：环境变量 JWT_SECRET 未设置，产物里的 jwtSecret 取自配置文件')
  }
  writeFileSync(
    path.join(releaseDir, 'config.json'),
    `${JSON.stringify(config, null, 2)}\n`,
    'utf8'
  )
}

await buildFrontend()

rmSync(releaseDir, { recursive: true, force: true })
mkdirSync(releaseDir, { recursive: true })

await buildServer()

cpSync(path.join(root, 'dist'), path.join(releaseDir, 'dist'), { recursive: true })
writeConfig()
// 产物是 ESM，package.json 标记让 index.js 不依赖上级目录的模块类型
writeFileSync(
  path.join(releaseDir, 'package.json'),
  `${JSON.stringify({ type: 'module', private: true }, null, 2)}\n`,
  'utf8'
)

log('完成：')
log('  node release/index.js    # 页面与 /api/* 同源同端口')
log(`  端口取自 release/config.json，可用 CHAT_DEMO_HOST / CHAT_DEMO_PORT 覆盖`)
