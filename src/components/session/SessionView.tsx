import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import { renameSession } from '../../services/chat/store.js'
import type { Session } from '../../services/chat/types.js'
import { IconChevronDownOutline14 } from '../base/icons.js'
import { ChatInput } from '../chatInput/ChatInput.js'
import { MessageList } from '../messages/MessageList.js'
import { MobileHeader } from './MobileHeader.js'
import styles from './SessionView.module.css'

/** 会话页：标题栏（移动端为顶栏）+ 消息列表，输入框吸底 */
export const SessionView = ({
  session,
  streaming,
  siderCollapsed,
}: {
  session: Session
  streaming: boolean
  siderCollapsed: boolean
}) => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const title = session.title || t('untitledChat')
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [editWidth, setEditWidth] = useState<number | null>(null)
  const [showScrollBottom, setShowScrollBottom] = useState(false)
  const titleRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const scrollToBottomRef = useRef<() => void>(() => {})

  // 切换会话时退出标题编辑
  useEffect(() => {
    setEditing(false)
  }, [session.id])

  const startEdit = () => {
    if (isMobile) {
      return
    }
    setDraft(title)
    setEditWidth(titleRef.current?.getBoundingClientRect().width ?? null)
    setEditing(true)
  }

  const finish = (value: string) => {
    setEditing(false)
    const next = value.trim()
    if (next && next !== title) {
      renameSession(session.id, next)
    }
  }

  const titleClassName = clsx(styles.title, siderCollapsed && styles.withCollapsedSider)
  return (
    <div className={styles.view}>
      {isMobile ? (
        <MobileHeader title={title} />
      ) : (
        <div className={styles.header}>
          {editing ? (
            <div
              className={clsx(titleClassName, styles.titleEditing)}
              style={editWidth ? { width: editWidth } : undefined}
            >
              <input
                ref={inputRef}
                className={styles.titleInput}
                value={draft}
                aria-label={t('sessionItemMenuRenameOption')}
                autoFocus
                spellCheck={false}
                onFocus={(event) => event.target.select()}
                onChange={(event) => setDraft(event.target.value)}
                onBlur={(event) => finish(event.target.value)}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) {
                    return
                  }
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    finish(event.currentTarget.value)
                  } else if (event.key === 'Escape') {
                    setEditing(false)
                  }
                }}
              />
            </div>
          ) : (
            <div
              ref={titleRef}
              className={titleClassName}
              tabIndex={0}
              onClick={startEdit}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  startEdit()
                }
              }}
            >
              {title}
            </div>
          )}
        </div>
      )}
      <MessageList
        session={session}
        streaming={streaming}
        scrollToBottomRef={scrollToBottomRef}
        onAwayFromBottomChange={setShowScrollBottom}
        footer={
          <div className={styles.inputContainer}>
            {showScrollBottom ? (
              <button
                type="button"
                className={styles.scrollBottom}
                aria-label={t('scrollToBottom')}
                onClick={() => scrollToBottomRef.current()}
              >
                <IconChevronDownOutline14 />
              </button>
            ) : null}
            <ChatInput sessionId={session.id} />
            <div className={styles.caveat}>{t('contentCaveat')}</div>
          </div>
        }
      />
    </div>
  )
}
