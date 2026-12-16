import clsx from 'clsx'
import { memo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  IconCheckOutline14,
  IconEditOutline16,
  IconEllipsisOutline16,
  IconMultiSelectOutline16,
  IconPinOutline16,
  IconTrashOutline16,
  IconUnpinOutline16,
} from '../base/icons.js'
import { renameSession, selectSession, toggleSessionPin } from '../../services/chat/store.js'
import type { SessionSummary } from '../../services/chat/types.js'
import { IconButton } from '../base/IconButton.js'
import { Menu } from '../base/Menu.js'
import { closeMobileSider } from './mobileSiderState.js'
import styles from './SessionItem.module.css'

export const SessionItem = memo(function SessionItem({
  session,
  active,
  selectMode = false,
  selected = false,
  onToggleSelect,
  onMultiSelect,
  onDelete,
}: {
  session: SessionSummary
  active: boolean
  /** 多选模式下点击整行切换选中，不进入会话 */
  selectMode?: boolean
  selected?: boolean
  onToggleSelect?: () => void
  onMultiSelect?: () => void
  onDelete: () => void
}) {
  const t = useTranslate()
  const [editing, setEditing] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const displayTitle = session.title || t('untitledChat')

  if (editing) {
    const finish = (title: string) => {
      setEditing(false)
      if (title.trim() && title.trim() !== displayTitle) {
        renameSession(session.id, title.trim())
      }
    }
    return (
      <input
        className={styles.renameInput}
        defaultValue={displayTitle}
        autoFocus
        onFocus={(event) => event.target.select()}
        onBlur={(event) => finish(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            finish(event.currentTarget.value)
          } else if (event.key === 'Escape') {
            setEditing(false)
          }
        }}
      />
    )
  }

  if (selectMode) {
    return (
      <div className={styles.item} role="button" aria-pressed={selected} onClick={onToggleSelect}>
        <span className={clsx(styles.checkbox, selected && styles.checkboxChecked)}>
          {selected ? <IconCheckOutline14 /> : null}
        </span>
        <div className={styles.title}>{displayTitle}</div>
      </div>
    )
  }

  return (
    <div
      className={clsx(styles.item, active && styles.active)}
      onClick={() => {
        selectSession(session.id)
        closeMobileSider()
      }}
    >
      <div className={styles.title}>{displayTitle}</div>
      {/* 菜单展开时保持操作组可见，否则锚点被隐藏会让菜单失去定位 */}
      <div
        className={clsx(styles.action, menuOpen && styles.actionOpen)}
        onClick={(event) => event.stopPropagation()}
      >
        <Menu
          onOpenChange={setMenuOpen}
          options={[
            {
              key: 'rename',
              label: t('sessionItemMenuRenameOption'),
              icon: <IconEditOutline16 />,
              onSelect: () => setEditing(true),
            },
            {
              key: 'pin',
              label: session.pinned
                ? t('sessionItemMenuUnpinOption')
                : t('sessionItemMenuPinOption'),
              icon: session.pinned ? <IconUnpinOutline16 /> : <IconPinOutline16 />,
              onSelect: () => toggleSessionPin(session.id),
            },
            {
              key: 'multi-select',
              label: t('sessionItemMenuMultiSelectOption'),
              icon: <IconMultiSelectOutline16 />,
              onSelect: () => onMultiSelect?.(),
            },
            {
              key: 'delete',
              label: t('delete'),
              icon: <IconTrashOutline16 />,
              danger: true,
              onSelect: onDelete,
            },
          ]}
        >
          {({ toggle }) => (
            <IconButton icon={<IconEllipsisOutline16 />} aria-label={t('more')} onClick={toggle} />
          )}
        </Menu>
      </div>
    </div>
  )
})
