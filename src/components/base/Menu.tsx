import clsx from 'clsx'
import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useAnchoredPosition, useDismiss } from './anchored.js'
import styles from './Menu.module.css'

export type MenuOption = {
  key: string
  label: string
  icon: ReactNode
  danger?: boolean
  onSelect: () => void
}

/** 点击触发，默认向下展开；点外部或 Esc 关闭 */
export const Menu = ({
  options,
  onOpenChange,
  side = 'bottom',
  align = 'start',
  children,
}: {
  options: MenuOption[]
  /** 展开状态变化时回调，便于外部把触发元素保持在可见状态 */
  onOpenChange?: (open: boolean) => void
  /** 优先展开的方向，靠近视口边缘时自动翻面 */
  side?: 'top' | 'bottom'
  /** 相对触发元素的水平对齐方式 */
  align?: 'start' | 'end'
  children: (props: { open: boolean; toggle: () => void }) => ReactNode
}) => {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  // 左侧对齐并再左移 5px，让菜单文字与触发元素图标对齐
  const { anchorRef, floatingRef, position } = useAnchoredPosition<HTMLSpanElement, HTMLDivElement>(
    open,
    { align, alignOffset: align === 'start' ? -5 : 0, offset: 4, side }
  )
  useDismiss(open, [anchorRef, floatingRef], close)

  useEffect(() => {
    onOpenChange?.(open)
  }, [onOpenChange, open])

  return (
    <>
      <span ref={anchorRef} className={styles.anchor}>
        {children({ open, toggle: () => setOpen((value) => !value) })}
      </span>
      {open
        ? createPortal(
            <div
              ref={floatingRef}
              className={styles.menu}
              style={position ?? { top: 0, left: 0, visibility: 'hidden' }}
              role="menu"
            >
              {options.map((option) => (
                <div
                  key={option.key}
                  role="menuitem"
                  className={clsx(styles.option, option.danger && styles.danger)}
                  onClick={() => {
                    setOpen(false)
                    option.onSelect()
                  }}
                >
                  <span className={styles.icon}>{option.icon}</span>
                  {option.label}
                </div>
              ))}
            </div>,
            document.body
          )
        : null}
    </>
  )
}
