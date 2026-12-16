import clsx from 'clsx'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslate } from '../../i18n/index.js'
import { useSettings } from '../../services/settings.js'
import { useAuthStore } from '../../services/auth.js'
import { selectSession } from '../../services/chat/store.js'
import { searchConversations, type ConversationSearchHit } from '../../services/chat/search.js'
import {
  IconChatBubbleOutline20,
  IconCloseOutline16,
  IconSearchOutline16,
  IconSearchWarningOutline16,
} from '../base/icons.js'
import { closeMobileSider } from '../sider/mobileSiderState.js'
import {
  closeConversationSearch,
  jumpToMessage,
  useConversationSearch,
} from './conversationSearchState.js'
import styles from './ConversationSearchModal.module.css'

const DAY = 86_400_000
const startOfDay = (time: number) => new Date(time).setHours(0, 0, 0, 0)

/** 结果右侧日期：今天 / 昨天 / 月日，与官网一致 */
const formatSearchDate = (time: number, locale: string, t: ReturnType<typeof useTranslate>) => {
  const diff = Math.floor((Date.now() - startOfDay(time)) / DAY)
  if (diff <= 0) {
    return t('sessionHistoryTimelineLabelToday')
  }
  if (diff <= 1) {
    return t('sessionHistoryTimelineLabelYesterday')
  }
  const date = new Date(time)
  if (locale === 'zh-CN') {
    return `${date.getMonth() + 1}月${date.getDate()}日`
  }
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(date)
}

/** 把命中片段切成普通文本与高亮文本 */
const renderSnippet = (text: string, start: number, length: number): ReactNode => {
  const end = Math.min(text.length, start + length)
  if (start < 0 || start >= text.length || length <= 0) {
    return text
  }
  return (
    <>
      {text.slice(0, start)}
      <span className={styles.highlight}>{text.slice(start, end)}</span>
      {text.slice(end)}
    </>
  )
}

/** 对话搜索弹窗：居中搜索框 + 结果下拉，交互对齐 DeepSeek 官网 */
export const ConversationSearchModal = () => {
  const t = useTranslate()
  const open = useConversationSearch((state) => state.open)
  const locale = useSettings((state) => state.locale)
  const username = useAuthStore((state) => state.username)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<ConversationSearchHit[]>([])
  const [loading, setLoading] = useState(false)
  const [searched, setSearched] = useState(false)
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  // 打开时重置状态并聚焦输入框
  useEffect(() => {
    if (!open) {
      return
    }
    setQuery('')
    setResults([])
    setActive(0)
    setSearched(false)
    setLoading(false)
    const frame = requestAnimationFrame(() => inputRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [open])

  // Esc 关闭
  useEffect(() => {
    if (!open) {
      return
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeConversationSearch()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])

  // 输入防抖搜索，新请求取消旧请求
  useEffect(() => {
    if (!open) {
      return
    }
    const keyword = query.trim()
    if (!keyword) {
      setResults([])
      setSearched(false)
      setLoading(false)
      setActive(0)
      return
    }
    const controller = new AbortController()
    setLoading(true)
    const timer = window.setTimeout(() => {
      searchConversations(keyword, controller.signal)
        .then((hits) => {
          if (controller.signal.aborted) {
            return
          }
          setResults(hits)
          setActive(0)
          setSearched(true)
          setLoading(false)
        })
        .catch(() => {
          if (controller.signal.aborted) {
            return
          }
          setResults([])
          setSearched(true)
          setLoading(false)
        })
    }, 180)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query, open])

  if (!open) {
    return null
  }

  const openHit = (hit: ConversationSearchHit) => {
    closeConversationSearch()
    jumpToMessage(hit.sessionId, hit.messageId)
    selectSession(hit.sessionId)
    closeMobileSider()
  }

  const hasQuery = query.trim() !== ''
  const initial = (username ?? '?').slice(0, 1).toUpperCase()

  return createPortal(
    <div
      className={styles.overlay}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          closeConversationSearch()
        }
      }}
    >
      <div
        className={clsx(styles.modal, hasQuery && styles.modalExpanded)}
        role="dialog"
        aria-modal="true"
        aria-label={t('searchChats')}
      >
        <div className={styles.header}>
          <span className={styles.searchIcon}>
            <IconSearchOutline16 />
          </span>
          <input
            ref={inputRef}
            className={styles.input}
            type="text"
            role="searchbox"
            value={query}
            placeholder={t('searchChatPlaceholder')}
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) {
                return
              }
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                setActive((index) => (results.length === 0 ? 0 : (index + 1) % results.length))
              } else if (event.key === 'ArrowUp') {
                event.preventDefault()
                setActive((index) =>
                  results.length === 0 ? 0 : (index - 1 + results.length) % results.length
                )
              } else if (event.key === 'Enter') {
                event.preventDefault()
                const hit = results[active]
                if (hit) {
                  openHit(hit)
                }
              }
            }}
          />
          <span className={styles.headerDivider} aria-hidden="true" />
          <button
            type="button"
            className={styles.closeButton}
            aria-label={t('close')}
            onClick={closeConversationSearch}
          >
            <IconCloseOutline16 />
          </button>
        </div>
        {hasQuery ? (
          <div className={styles.results} role="listbox" aria-label={t('searchChats')}>
            {searched && !loading && results.length === 0 ? (
              <div className={styles.empty}>
                <IconSearchWarningOutline16 />
                <span>{t('searchNoResults')}</span>
              </div>
            ) : (
              results.map((hit, index) => {
                const title = hit.title || t('untitledChat')
                return (
                  <div
                    key={`${hit.sessionId}-${hit.messageId ?? 'title'}-${index}`}
                    role="option"
                    aria-selected={index === active}
                    className={clsx(styles.row, index === active && styles.rowActive)}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => openHit(hit)}
                  >
                    <div className={styles.rowIcon}>
                      {hit.role === 'user' ? (
                        <span className={styles.userAvatar}>{initial}</span>
                      ) : (
                        <IconChatBubbleOutline20 />
                      )}
                    </div>
                    <div className={styles.rowBody}>
                      <div className={styles.rowTitleLine}>
                        <span className={styles.rowTitle}>
                          {hit.role === 'title'
                            ? renderSnippet(title, hit.matchStart, hit.matchLength)
                            : title}
                        </span>
                        <span className={styles.rowDate}>
                          {formatSearchDate(hit.updatedAt, locale, t)}
                        </span>
                      </div>
                      {hit.role !== 'title' ? (
                        <div className={styles.rowSnippet}>
                          {renderSnippet(hit.snippet, hit.matchStart, hit.matchLength)}
                        </div>
                      ) : null}
                    </div>
                  </div>
                )
              })
            )}
          </div>
        ) : null}
      </div>
    </div>,
    document.body
  )
}
