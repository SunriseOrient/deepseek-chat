import { readLoginToken } from '../loginToken.js'

/**
 * 后端接口客户端。
 * 地址用相对路径：开发环境由 rspack 开发服务器代理到后端，生产环境与前端同源。
 */

/** 后端接口前缀 */
const BACKEND_BASE = './api'

export class BackendError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
    this.name = 'BackendError'
  }
}

/** 登录失效时的回调，由 auth 模块注册，避免两个模块互相引用 */
let unauthorizedHandler: () => void = () => {}

/** 注册登录失效回调 */
export const setUnauthorizedHandler = (handler: () => void): void => {
  unauthorizedHandler = handler
}

/** 从响应体里取错误文案；不是 JSON 时用原文 */
const readErrorMessage = async (response: Response): Promise<string> => {
  const text = await response.text().catch(() => '')
  try {
    const body: unknown = JSON.parse(text)
    if (typeof body === 'object' && body !== null && 'error' in body) {
      const error = (body as { error?: { message?: unknown } }).error
      if (typeof error?.message === 'string') {
        return error.message
      }
    }
  } catch {
    // 非 JSON 响应体直接展示原文
  }
  return text || response.statusText
}

/** 带登录令牌请求后端；失败抛出 BackendError */
export const backendRequest = async (
  path: string,
  init: RequestInit = {}
): Promise<Response> => {
  const headers = new Headers(init.headers)
  const token = readLoginToken()
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  let response: Response
  try {
    response = await fetch(`${BACKEND_BASE}${path}`, { ...init, headers })
  } catch (error) {
    throw new BackendError(
      0,
      error instanceof Error ? error.message : String(error)
    )
  }
  if (!response.ok) {
    const message = await readErrorMessage(response)
    if (response.status === 401) {
      unauthorizedHandler()
    }
    throw new BackendError(response.status, message)
  }
  return response
}
