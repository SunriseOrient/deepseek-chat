import { useEffect, type RefObject } from 'react'
import { closeMobileSider, openMobileSider, useMobileSider } from './mobileSiderState.js'

/** 判定为水平拖拽前允许的微小位移 */
const LOCK_DISTANCE = 6
/** 松手时决定开合的进度阈值 */
const OPEN_PROGRESS = 0.3
/** 快速轻扫的速度阈值（px/ms） */
const FLICK_VELOCITY = 0.35
/** 抽屉占视口宽度比例 */
const DRAWER_RATIO = 0.8
/** 展开时主内容卡片缩放比例 */
const CARD_SCALE = 0.96
/** 展开时主内容内容层不透明度 */
const CONTENT_OPACITY = 0.3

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
 *
 * 性能要点：拖拽时直接写抽屉/主内容的 transform 与内容层/底色层的 opacity，
 * 每帧只改合成层属性，不通过祖先 CSS 变量触发整棵会话 DOM 的样式重算。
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
    const drawer = frame.querySelector<HTMLElement>('[data-mobile-drawer]')
    const main = frame.querySelector<HTMLElement>('[data-mobile-main]')
    const mainInner = frame.querySelector<HTMLElement>('[data-mobile-main-inner]')
    const backdrop = frame.querySelector<HTMLElement>('[data-mobile-main-bg]')
    if (!drawer || !main) {
      return
    }
    const animated: (HTMLElement | null)[] = [drawer, main, mainInner, backdrop]

    let tracking = false
    let horizontal = false
    let startX = 0
    let startY = 0
    let startedAt = 0
    let startedOpen = false
    let progress = 0
    let lastDx = 0
    let viewportWidth = frame.clientWidth
    let pendingProgress = 0
    let frameRequest = 0

    /** 直接写入合成层属性：位移/缩放/透明度，不触发后代样式重算与重排 */
    const paintProgress = (value: number) => {
      const width = viewportWidth * DRAWER_RATIO
      drawer.style.transform = `translate3d(${-(width * (1 - value))}px, 0, 0)`
      main.style.transform = `translate3d(${width * value}px, 0, 0) scale(${
        1 - (1 - CARD_SCALE) * value
      })`
      if (mainInner) {
        mainInner.style.opacity = String(1 - (1 - CONTENT_OPACITY) * value)
      }
      if (backdrop) {
        backdrop.style.opacity = String(value)
      }
    }
    const applyProgress = (value: number) => {
      progress = Math.min(1, Math.max(0, value))
      pendingProgress = progress
      // 一帧内多次 touchmove 合并为一次写入
      if (!frameRequest) {
        frameRequest = requestAnimationFrame(() => {
          frameRequest = 0
          paintProgress(pendingProgress)
        })
      }
    }
    const beginDrag = () => {
      viewportWidth = frame.clientWidth
      for (const el of animated) {
        if (el) {
          el.style.transition = 'none'
        }
      }
      frame.setAttribute('data-drawer-dragging', '')
      paintProgress(startedOpen ? 1 : 0)
    }
    const endDrag = () => {
      if (frameRequest) {
        cancelAnimationFrame(frameRequest)
        frameRequest = 0
      }
      frame.removeAttribute('data-drawer-dragging')
      for (const el of animated) {
        if (el) {
          el.style.removeProperty('transition')
          el.style.removeProperty('transform')
          el.style.removeProperty('opacity')
        }
      }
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
        beginDrag()
      }
      if (event.cancelable) {
        event.preventDefault()
      }
      lastDx = dx
      applyProgress((startedOpen ? 1 : 0) + dx / (viewportWidth * DRAWER_RATIO))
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
      // 等开合状态对应的类先落到 DOM，再撤掉内联拖拽样式，过渡从当前位置继续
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
