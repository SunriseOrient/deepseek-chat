import { create } from 'zustand'

/** 对话搜索弹窗开关 */
export const useConversationSearch = create<{ open: boolean }>(() => ({ open: false }))

export const openConversationSearch = () => useConversationSearch.setState({ open: true })

export const closeConversationSearch = () => useConversationSearch.setState({ open: false })

/** 点击搜索结果后要定位的消息；nonce 让重复点击同一条也能再次触发 */
export type MessageJumpTarget = {
  sessionId: string
  messageId: string | null
  nonce: number
}

export const useMessageJump = create<{ target: MessageJumpTarget | null }>(() => ({ target: null }))

export const jumpToMessage = (sessionId: string, messageId: string | null) =>
  useMessageJump.setState((state) => ({
    target: { sessionId, messageId, nonce: (state.target?.nonce ?? 0) + 1 },
  }))

export const clearMessageJump = () => useMessageJump.setState({ target: null })
