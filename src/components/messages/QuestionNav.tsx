import clsx from 'clsx'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { useTranslate } from '../../i18n/index.js'
import styles from './QuestionNav.module.css'

export type QuestionItem = { id: string; text: string }

/**
 * 右侧会话提问导航：竖条上的刻度对应用户提问，悬停展开提问列表，
 * 点击滚动到对应提问，滚动时高亮当前提问（布局对齐官网）。
 */
export const QuestionNav = ({
  questions,
  scrollRef,
}: {
  questions: QuestionItem[]
  scrollRef: RefObject<HTMLDivElement | null>
}) => {
  const t = useTranslate()
  const [active, setActive] = useState(0)
  const railRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const idsKey = questions.map((question) => question.id).join('|')

  // 根据滚动位置计算当前提问；接近底部时固定为最后一个
  useEffect(() => {
    const scroller = scrollRef.current
    if (!scroller || questions.length === 0) {
      return
    }
    let frame = 0
    const compute = () => {
      frame = 0
      const scrollerRect = scroller.getBoundingClientRect()
      const threshold = scrollerRect.top + Math.max(120, scrollerRect.height * 0.35)
      let index = 0
      questions.forEach((question, i) => {
        const el = document.querySelector<HTMLElement>(
          `[data-message-id="${CSS.escape(question.id)}"]`
        )
        if (el && el.getBoundingClientRect().top <= threshold) {
          index = i
        }
      })
      if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 8) {
        index = questions.length - 1
      }
      setActive((previous) => (previous === index ? previous : index))
    }
    const onScroll = () => {
      if (!frame) {
        frame = requestAnimationFrame(compute)
      }
    }
    compute()
    const timer = window.setTimeout(compute, 150)
    scroller.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      scroller.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
    // 仅在提问列表或滚动容器变化时重新绑定
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, scrollRef])

  // 当前提问变化时，把竖条里的刻度滚进可视区域
  useEffect(() => {
    const rail = railRef.current
    const item = rail?.querySelector<HTMLElement>(`[data-question-index="${active}"]`)
    if (!rail || !item) {
      return
    }
    const railRect = rail.getBoundingClientRect()
    const itemRect = item.getBoundingClientRect()
    if (itemRect.top < railRect.top) {
      rail.scrollTop -= railRect.top - itemRect.top
    } else if (itemRect.bottom > railRect.bottom) {
      rail.scrollTop += itemRect.bottom - railRect.bottom
    }
  }, [active])

  // 提问列表打开时让当前提问处于列表中间位置
  useEffect(() => {
    const panel = panelRef.current
    const row = panel?.querySelector<HTMLElement>(`[data-panel-index="${active}"]`)
    if (!panel || !row) {
      return
    }
    const panelRect = panel.getBoundingClientRect()
    const rowRect = row.getBoundingClientRect()
    panel.scrollTop += rowRect.top - panelRect.top - (panelRect.height - rowRect.height) / 2
  }, [active, idsKey])

  if (questions.length === 0) {
    return null
  }

  const scrollToQuestion = (id: string) => {
    const scroller = scrollRef.current
    const el = document.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(id)}"]`)
    if (!scroller || !el) {
      return
    }
    const delta = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top
    scroller.scrollTo({ top: Math.max(0, scroller.scrollTop + delta - 16), behavior: 'smooth' })
  }

  return (
    <nav className={styles.nav} aria-label={t('questionNavLabel')}>
      <div className={styles.panel} role="menu" ref={panelRef}>
        <div className={styles.panelList}>
          {questions.map((question, index) => (
            <button
              key={question.id}
              type="button"
              role="menuitem"
              data-panel-index={index}
              className={clsx(styles.panelRow, index === active && styles.panelRowActive)}
              title={question.text}
              onClick={() => scrollToQuestion(question.id)}
            >
              <span className={styles.panelLabel}>{question.text}</span>
              <span className={styles.panelDash}>
                <span className={styles.dash} />
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className={styles.rail} ref={railRef}>
        <div className={styles.railList}>
          {questions.map((question, index) => (
            <button
              key={question.id}
              type="button"
              className={clsx(styles.railItem, index === active && styles.railItemActive)}
              data-question-index={index}
              aria-label={question.text}
              onClick={() => scrollToQuestion(question.id)}
            >
              <span className={styles.dash} />
            </button>
          ))}
        </div>
      </div>
    </nav>
  )
}
