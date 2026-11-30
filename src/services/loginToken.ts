/**
 * 登录令牌的存放位置：只落 localStorage，有效期由服务端签发的 JWT 决定（默认 30 天）。
 * 单独成模块是为了避免 auth 与后端请求封装互相引用。
 */
const TOKEN_KEY = 'chat-demo:login-token'

/** 读取登录令牌；没有或存储不可用时返回 null */
export const readLoginToken = (): string | null => {
  try {
    const token = localStorage.getItem(TOKEN_KEY)
    return token && token !== '' ? token : null
  } catch {
    return null
  }
}

/** 写入或清除登录令牌 */
export const writeLoginToken = (token: string | null): void => {
  try {
    if (token === null) {
      localStorage.removeItem(TOKEN_KEY)
    } else {
      localStorage.setItem(TOKEN_KEY, token)
    }
  } catch {
    // 存储不可用时只在本次页面内生效
  }
}
