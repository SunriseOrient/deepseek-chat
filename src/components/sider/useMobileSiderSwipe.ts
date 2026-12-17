import { useEffect, type RefObject } from 'react'
import { closeMobileSider, openMobileSider, useMobileSider } from './mobileSiderState.js'

/** 判定为水平拖拽前允许的微小位移 */
const LOCK_DISTANCE = 6
/** 松手时决定开合的进度阈值 */
const OPEN_PROGRESS = 0.3
/** 快速轻扫的速度阈值（px/ms） */
const FLICK_VELOCITY = 0.35

/** 输入框或可横向滚动的内容（代码块、表格等）上不抢左右滑手势 */
const isHorizontalContent = (frame: HTMLElement, target: EventTarget | null): boolean => {
  if (!(target instanceof Element)) {
    return false
  }
  if (target.closest('textarea, input, [contenteditable="true"]')) {
    return true
  }
  let node: Element | null = target
  while (node && node !== frame) {
    const style = getComputedStyle(node)
    if (
      (style.overflowX === 'auto' || style.overflowX === 'scroll') &&
      node.scrollWidth > node.clientWidth + 1
    ) {
      return true
    }
    node = node.parentElement
  }
  return false
}

/**
 * 小屏菜单滑动开关：
 * - 关闭时在页面任意位置向右滑（输入框与可横向滚动区域除外），抽屉与主内容跟随手指移动
 * - 展开时在任意位置向左滑关闭；纵向滚动手势不拦截
 * 拖拽过程中通过 --mobile-drawer-p（0~1）驱动抽屉位移与主内容卡片缩放。
 */
export const useMobileSiderSwipe = (
  frameRef: RefObject<HTMLDivElement | null>,
  enabled: boolean
) => {
  useEffect(() => {
    if (!enabled) {
      return
    }
    const frame = frameRef.current
    if (!frame) {
      return
    }
    let tracking = false
    let horizontal = false
    let startX = 0
    let startY = 0
    let startedAt = 0
    let startedOpen = false
    let progress = 0
    let lastDx = 0

    const drawerWidth = () => frame.clientWidth * 0.8
    const applyProgress = (value: number) => {
      progress = Math.min(1, Math.max(0, value))
      frame.style.setProperty('--mobile-drawer-p', String(progress))
    }
    const endDrag = () => {
      frame.removeAttribute('data-drawer-dragging')
      frame.style.removeProperty('--mobile-drawer-p')
    }
    // 滑动结束后浏览器还会补发 click，需要拦掉以免误触会话或按钮
    const suppressClick = () => {
      const onClick = (event: MouseEvent) => {
        event.stopPropagation()
        event.preventDefault()
        window.removeEventListener('click', onClick, true)
      }
      window.addEventListener('click', onClick, true)
      window.setTimeout(() => window.removeEventListener('click', onClick, true), 80)
    }
    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) {
        return
      }
      const touch = event.touches[0]
      startedOpen = useMobileSider.getState().open
      // 输入框 / 可横向滚动内容上的左右滑保留原生行为
      if (isHorizontalContent(frame, event.target)) {
        return
      }
      tracking = true
      horizontal = false
      startX = touch.clientX
      startY = touch.clientY
      startedAt = performance.now()
      lastDx = 0
      progress = startedOpen ? 1 : 0
    }
    const onTouchMove = (event: TouchEvent) => {
      if (!tracking || event.touches.length !== 1) {
        return
      }
      const touch = event.touches[0]
      const dx = touch.clientX - startX
      const dy = touch.clientY - startY
      if (!horizontal) {
        if (Math.abs(dx) < LOCK_DISTANCE && Math.abs(dy) < LOCK_DISTANCE) {
          return
        }
        // 纵向手势或方向相反时放弃，交给页面滚动 / 默认行为
        if (Math.abs(dx) <= Math.abs(dy) * 1.2) {
          tracking = false
          return
        }
        if ((startedOpen && dx >= 0) || (!startedOpen && dx <= 0)) {
          tracking = false
          return
        }
        horizontal = true
        frame.setAttribute('data-drawer-dragging', '')
        applyProgress(startedOpen ? 1 : 0)
      }
      if (event.cancelable) {
        event.preventDefault()
      }
      lastDx = dx
      applyProgress((startedOpen ? 1 : 0) + dx / drawerWidth())
    }
    const finish = (commit: boolean) => {
      if (!tracking) {
        return
      }
      tracking = false
      if (!horizontal) {
        return
      }
      horizontal = false
      suppressClick()
      const elapsed = Math.max(1, performance.now() - startedAt)
      const velocity = lastDx / elapsed
      const shouldOpen = startedOpen
        ? !(progress < 1 - OPEN_PROGRESS || velocity < -FLICK_VELOCITY)
        : progress > OPEN_PROGRESS || velocity > FLICK_VELOCITY
      if (commit) {
        if (shouldOpen) {
          openMobileSider()
        } else {
          closeMobileSider()
        }
      }
      // 等开合状态对应的类先落到 DOM，再撤掉拖拽覆盖样式，过渡从当前位置继续
      requestAnimationFrame(endDrag)
    }
    const onTouchEnd = () => finish(true)
    const onTouchCancel = () => finish(false)

    frame.addEventListener('touchstart', onTouchStart, { passive: true })
    window.addEventListener('touchmove', onTouchMove, { passive: false })
    window.addEventListener('touchend', onTouchEnd, { passive: true })
    window.addEventListener('touchcancel', onTouchCancel, { passive: true })
    return () => {
      endDrag()
      frame.removeEventListener('touchstart', onTouchStart)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('touchend', onTouchEnd)
      window.removeEventListener('touchcancel', onTouchCancel)
    }
  }, [enabled, frameRef])
}
