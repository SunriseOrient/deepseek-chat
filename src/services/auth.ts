import { create } from 'zustand'
import { translate } from '../i18n/index.js'
import { BackendError, backendRequest, setUnauthorizedHandler } from './api/backend.js'
import { readLoginToken, writeLoginToken } from './loginToken.js'

/**
 * 登录态与 AI 会话密钥。
 *
 * - 登录令牌落在 localStorage，有效期由服务端签发的 JWT 决定（默认 30 天）。
 * - AI 会话密钥只保存在内存里：刷新页面后由 restoreSession 重新向服务端索取，绝不落地。
 */

export type AuthStatus = 'loading' | 'anonymous' | 'authenticated'

type AuthState = {
  status: AuthStatus
  username: string | null
  /** 登录页展示的错误文案 */
  error: string | null
}

export const useAuthStore = create<AuthState>(() => ({
  status: 'loading',
  username: null,
  error: null,
}))

/** AI 会话密钥与 AI 服务地址：只在内存中存在 */
let aiKey: string | null = null
let aiOrigin: string | null = null

/** 当前 AI 会话密钥；未登录时为空串 */
export const getAiKey = (): string => aiKey ?? ''

/** 当前 AI 服务地址；未登录时用构建期配置的默认值 */
export const getApiOrigin = (): string => aiOrigin ?? __API_ORIGIN__

type AuthPayload = {
  token?: string
  username?: string
  expiresAt?: number | null
  aiKey?: string
  aiOrigin?: string
}

const applySession = (payload: AuthPayload): void => {
  aiKey = typeof payload.aiKey === 'string' ? payload.aiKey : null
  aiOrigin = typeof payload.aiOrigin === 'string' ? payload.aiOrigin : null
  useAuthStore.setState({
    status: 'authenticated',
    username: payload.username ?? null,
    error: null,
  })
}

/** 清空本机登录态与内存中的密钥 */
const clearSession = (error: string | null): void => {
  writeLoginToken(null)
  aiKey = null
  aiOrigin = null
  useAuthStore.setState({ status: 'anonymous', username: null, error })
}

/** 登录：校验账号并取回 AI 会话密钥 */
export const login = async (username: string, password: string): Promise<void> => {
  const response = await backendRequest('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  const payload = (await response.json()) as AuthPayload
  if (typeof payload.token !== 'string') {
    throw new Error('登录响应缺少令牌')
  }
  writeLoginToken(payload.token)
  applySession(payload)
}

/**
 * 页面启动时恢复登录态：
 * 有令牌就向服务端换回 AI 会话密钥，令牌失效则回到未登录。
 */
export const restoreSession = async (): Promise<void> => {
  if (!readLoginToken()) {
    useAuthStore.setState({ status: 'anonymous', username: null, error: null })
    return
  }
  try {
    const response = await backendRequest('/auth/session')
    const payload = (await response.json()) as AuthPayload
    applySession(payload)
  } catch (error) {
    // 令牌确实无效才删除；网络异常时保留令牌，恢复后还能继续使用
    if (error instanceof BackendError && error.status !== 401) {
      useAuthStore.setState({
        status: 'anonymous',
        username: null,
        error: translate('loginNetworkError'),
      })
      return
    }
    clearSession(null)
  }
}

/** 退出登录：删除本机令牌并清空内存中的密钥 */
export const logout = async (): Promise<void> => {
  try {
    // 先带着令牌通知服务端，再清理本机登录态，否则请求会以未登录身份发出
    await backendRequest('/auth/logout', { method: 'POST' })
  } catch {
    // 令牌无状态，退出请求失败不影响本机清理
  } finally {
    clearSession(null)
  }
}

// 后端返回 401 说明登录已失效，清空本机登录态
setUnauthorizedHandler(() => {
  clearSession(null)
})
