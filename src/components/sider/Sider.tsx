import clsx from 'clsx'
import { useEffect, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  IconCloseOutline16,
  IconDeepSeekWordmark,
  IconEllipsisOutline16,
  IconListOutline16,
  IconLogoutOutline16,
  IconPanelLeftOutline16,
  IconPinOutline16,
  IconSearchOutline16,
  IconSettingsOutline16,
  IconTrashOutline16,
  IconUnpinOutline16,
  NewChatIcon,
} from '../base/icons.js'
import { setSiderCollapsed } from '../../services/settings.js'
import { groupSessions } from '../../services/chat/sessionGroups.js'
import {
  newChat,
  removeSession,
  toggleSessionPin,
  useChatStore,
} from '../../services/chat/store.js'
import type { SessionSummary } from '../../services/chat/types.js'
import { logout, useAuthStore } from '../../services/auth.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Menu } from '../base/Menu.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { openConversationSearch } from '../search/conversationSearchState.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { closeMobileSider, useMobileSider } from './mobileSiderState.js'
import { SessionItem } from './SessionItem.js'
import styles from './Sider.module.css'

/** 展开的侧边栏：品牌与顶部操作、开启新对话、按时间分组的会话列表、底部用户菜单；移动端放在抽屉里，收起按钮关闭抽屉 */
export const Sider = ({ mobile = false }: { mobile?: boolean }) => {
  const t = useTranslate()
  const sessions = useChatStore((state) => state.sessions)
  const activeId = useChatStore((state) => state.activeId)
  const username = useAuthStore((state) => state.username)
  const [now, setNow] = useState(Date.now)
  const groups = useMemo(() => groupSessions(sessions, now, t), [sessions, now, t])
  const [deleting, setDeleting] = useState<SessionSummary | null>(null)
  const [deletePending, setDeletePending] = useState(false)
  // 置顶分组可收起，隐藏其中的会话
  const [pinnedCollapsed, setPinnedCollapsed] = useState(false)
  // 多选模式：从会话菜单进入并预选中该会话
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false)
  const [batchDeletePending, setBatchDeletePending] = useState(false)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      clearTimeout(timer)
      const time = Date.now()
      setNow(time)
      const midnight = new Date(time).setHours(24, 0, 0, 0)
      timer = setTimeout(refresh, midnight - time)
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refresh()
      }
    }
    refresh()
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('focus', refresh)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  // 置顶分组收起时只保留标题行
  const visibleGroups = useMemo(
    () =>
      groups.map((group) => (group.pinned && pinnedCollapsed ? { ...group, sessions: [] } : group)),
    [groups, pinnedCollapsed]
  )

  const selectedSessions = useMemo(
    () => sessions.filter((session) => selectedIds.has(session.id)),
    [sessions, selectedIds]
  )
  const allSelectedPinned =
    selectedSessions.length > 0 && selectedSessions.every((session) => session.pinned)

  const exitSelection = () => {
    setSelectMode(false)
    setSelectedIds(new Set())
  }

  const enterSelection = (sessionId: string) => {
    setSelectMode(true)
    setSelectedIds(new Set([sessionId]))
  }

  const toggleSelected = (sessionId: string) => {
    setSelectedIds((previous) => {
      const next = new Set(previous)
      if (next.has(sessionId)) {
        next.delete(sessionId)
      } else {
        next.add(sessionId)
      }
      return next
    })
  }

  // 多选模式下 Esc 退出；有确认弹窗打开时交给弹窗处理
  useEffect(() => {
    if (!selectMode) {
      return
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !batchDeleteOpen && !deleting) {
        exitSelection()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [selectMode, batchDeleteOpen, deleting])

  const toggleSelectedPin = () => {
    const target = !allSelectedPinned
    for (const session of selectedSessions) {
      if (session.pinned !== target) {
        toggleSessionPin(session.id)
      }
    }
  }

  const confirmBatchDelete = async () => {
    setBatchDeletePending(true)
    let failed = false
    try {
      for (const session of selectedSessions) {
        if (!(await removeSession(session.id))) {
          failed = true
        }
      }
    } finally {
      setBatchDeletePending(false)
      setBatchDeleteOpen(false)
      if (failed) {
        showToast({ key: 'sessionDeleteFailed', type: 'error' })
      }
      exitSelection()
    }
  }

  return (
    <div className={clsx(styles.sider, mobile && styles.mobile)}>
      <div className={styles.top}>
        <div className={styles.brand}>
          <IconDeepSeekWordmark />
        </div>
        <div className={styles.topActions}>
          {selectMode ? null : (
            <IconButton
              size="m"
              icon={<IconSearchOutline16 />}
              tooltip={t('searchChats')}
              tooltipPlacement="bottom"
              onClick={() => openConversationSearch()}
            />
          )}
          <IconButton
            size="m"
            icon={<IconPanelLeftOutline16 />}
            tooltip={t('collapseSiderbarButton')}
            tooltipPlacement="bottom"
            onClick={() => (mobile ? closeMobileSider() : setSiderCollapsed(true))}
          />
        </div>
      </div>
      {selectMode ? (
        <div className={styles.selectionHeader}>
          <span className={styles.selectionCount}>
            {t('selectedSessionsCount', { count: selectedSessions.length })}
          </span>
          <button
            type="button"
            className={styles.selectionClose}
            aria-label={t('close')}
            onClick={exitSelection}
          >
            <IconCloseOutline16 />
          </button>
        </div>
      ) : (
        <button
          type="button"
          className={styles.newChat}
          onClick={() => {
            newChat()
            closeMobileSider()
          }}
        >
          <span className={styles.newChatIcon}>
            <NewChatIcon />
          </span>
          {t('newChat')}
        </button>
      )}
      <div className={styles.listWrap}>
        <div className={styles.list}>
          {visibleGroups.map((group) => (
            <div key={group.key} className={styles.section}>
              <div className={styles.sectionHeader}>
                <span className={styles.sectionLabel}>{group.label}</span>
                {group.pinned ? (
                  <button
                    type="button"
                    className={clsx(
                      styles.sectionAction,
                      pinnedCollapsed && styles.sectionActionOpen
                    )}
                    aria-label={pinnedCollapsed ? t('siderExpandPinned') : t('siderCollapsePinned')}
                    onClick={() => setPinnedCollapsed((value) => !value)}
                  >
                    <IconListOutline16 />
                  </button>
                ) : null}
              </div>
              {group.sessions.map((session) => (
                <SessionItem
                  key={session.id}
                  session={session}
                  active={session.id === activeId}
                  selectMode={selectMode}
                  selected={selectedIds.has(session.id)}
                  onToggleSelect={() => toggleSelected(session.id)}
                  onMultiSelect={() => enterSelection(session.id)}
                  onDelete={() => setDeleting(session)}
                />
              ))}
              {group.pinned ? <div className={styles.divider} /> : null}
            </div>
          ))}
        </div>
      </div>
      <div className={styles.bottom}>
        {selectMode ? (
          <div className={styles.batchBar}>
            <button
              type="button"
              className={styles.batchButton}
              disabled={selectedSessions.length === 0}
              onClick={toggleSelectedPin}
            >
              {allSelectedPinned ? <IconUnpinOutline16 /> : <IconPinOutline16 />}
              <span>
                {allSelectedPinned
                  ? t('sessionItemMenuUnpinOption')
                  : t('sessionItemMenuPinOption')}
              </span>
            </button>
            <button
              type="button"
              className={clsx(styles.batchButton, styles.batchDelete)}
              disabled={selectedSessions.length === 0}
              onClick={() => setBatchDeleteOpen(true)}
            >
              <IconTrashOutline16 />
              <span>{t('delete')}</span>
            </button>
          </div>
        ) : (
          <div className={styles.user}>
            <span className={styles.avatar}>{(username ?? '?').slice(0, 1).toUpperCase()}</span>
            <span className={styles.userName}>{username}</span>
            <Menu
              side="top"
              align="end"
              options={[
                {
                  key: 'settings',
                  label: t('settings'),
                  icon: <IconSettingsOutline16 />,
                  onSelect: () => openSettings('general'),
                },
                {
                  key: 'logout',
                  label: t('settingsLogout'),
                  icon: <IconLogoutOutline16 />,
                  danger: true,
                  onSelect: () => {
                    void logout()
                  },
                },
              ]}
            >
              {({ toggle }) => (
                <IconButton
                  icon={<IconEllipsisOutline16 />}
                  aria-label={t('more')}
                  onClick={toggle}
                />
              )}
            </Menu>
          </div>
        )}
      </div>
      {deleting ? (
        <Modal
          title={t('deleteSessionModalContentTitle')}
          onClose={() => {
            if (!deletePending) {
              setDeleting(null)
            }
          }}
          footer={
            <>
              <Button variant="outlined" disabled={deletePending} onClick={() => setDeleting(null)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={deletePending}
                onClick={async () => {
                  setDeletePending(true)
                  try {
                    if (await removeSession(deleting.id)) {
                      setDeleting(null)
                    } else {
                      showToast({ key: 'sessionDeleteFailed', type: 'error' })
                    }
                  } finally {
                    setDeletePending(false)
                  }
                }}
              >
                {t('delete')}
              </Button>
            </>
          }
        >
          {t('deleteSessionWithFilesDescription')}
        </Modal>
      ) : null}
      {batchDeleteOpen ? (
        <Modal
          title={t('deleteSessionModalContentTitle')}
          onClose={() => {
            if (!batchDeletePending) {
              setBatchDeleteOpen(false)
            }
          }}
          footer={
            <>
              <Button
                variant="outlined"
                disabled={batchDeletePending}
                onClick={() => setBatchDeleteOpen(false)}
              >
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={batchDeletePending}
                onClick={() => void confirmBatchDelete()}
              >
                {t('delete')}
              </Button>
            </>
          }
        >
          {t('deleteSessionsDescription', { count: selectedSessions.length })}
        </Modal>
      ) : null}
    </div>
  )
}

/** 移动端抽屉：浮在页面上方，点空白区域关闭。 */
export const MobileSider = () => {
  const open = useMobileSider((state) => state.open)
  if (!open) {
    return null
  }
  return (
    <>
      <div className={styles.drawerMask} onClick={closeMobileSider} />
      <div className={styles.drawer}>
        <Sider mobile />
      </div>
    </>
  )
}
