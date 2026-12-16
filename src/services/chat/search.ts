import { backendRequest } from '../api/backend.js'

/** 对话搜索命中：标题命中或某条消息命中 */
export type ConversationSearchHit = {
  sessionId: string
  title: string
  updatedAt: number
  /** 标题命中时为 null */
  messageId: string | null
  role: 'title' | 'user' | 'assistant'
  snippet: string
  matchStart: number
  matchLength: number
}

/** 在后端搜索会话标题与消息内容 */
export const searchConversations = async (
  query: string,
  signal?: AbortSignal
): Promise<ConversationSearchHit[]> => {
  const response = await backendRequest(`/search?q=${encodeURIComponent(query)}`, { signal })
  const payload = (await response.json()) as { results?: ConversationSearchHit[] }
  return Array.isArray(payload.results) ? payload.results : []
}
