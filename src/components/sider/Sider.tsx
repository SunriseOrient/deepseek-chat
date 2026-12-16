import clsx from 'clsx'
import { useEffect, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  IconDeepSeekLogo,
  IconEllipsisOutline16,
  IconListOutline16,
  IconLogoutOutline16,
  IconPanelLeftOutline16,
  IconSearchOutline16,
  IconSettingsOutline16,
  NewChatIcon,
} from '../base/icons.js'
import { setSiderCollapsed } from '../../services/settings.js'
import { groupSessions } from '../../services/chat/sessionGroups.js'
import { newChat, removeSession, useChatStore } from '../../services/chat/store.js'
import type { SessionSummary } from '../../services/chat/types.js'
import { logout, useAuthStore } from '../../services/auth.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Menu } from '../base/Menu.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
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
  // 搜索框：展开后按标题过滤会话列表
  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState('')
  // 置顶分组可收起，隐藏其中的会话
  const [pinnedCollapsed, setPinnedCollapsed] = useState(false)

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

  // 搜索时按标题过滤，空关键词显示全部
  const visibleGroups = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return (
      groups
        .map((group) => ({
          ...group,
          sessions: keyword
            ? group.sessions.filter((session) =>
                (session.title || t('untitledChat')).toLowerCase().includes(keyword)
              )
            : group.sessions,
        }))
        .filter((group) => group.sessions.length > 0 || group.pinned)
        // 置顶分组收起时只保留标题行
        .map((group) => (group.pinned && pinnedCollapsed ? { ...group, sessions: [] } : group))
    )
  }, [groups, query, pinnedCollapsed, t])

  const toggleSearch = () => {
    setSearchOpen((open) => !open)
    setQuery('')
  }

  return (
    <div className={clsx(styles.sider, mobile && styles.mobile)}>
      <div className={styles.top}>
        <div className={styles.brand}>
          <IconDeepSeekLogo size={24} />
          <span className={styles.brandName}>{t('appName')}</span>
        </div>
        <div className={styles.topActions}>
          <IconButton
            size="m"
            icon={<IconSearchOutline16 />}
            tooltip={t('searchChats')}
            tooltipPlacement="bottom"
            onClick={toggleSearch}
          />
          <IconButton
            size="m"
            icon={<IconPanelLeftOutline16 />}
            tooltip={t('collapseSiderbarButton')}
            tooltipPlacement="bottom"
            onClick={() => (mobile ? closeMobileSider() : setSiderCollapsed(true))}
          />
        </div>
      </div>
      {searchOpen ? (
        <input
          className={styles.searchInput}
          type="text"
          value={query}
          placeholder={t('searchChats')}
          autoFocus
          spellCheck={false}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              toggleSearch()
            }
          }}
        />
      ) : null}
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
                  onDelete={() => setDeleting(session)}
                />
              ))}
              {group.pinned ? <div className={styles.divider} /> : null}
            </div>
          ))}
        </div>
      </div>
      <div className={styles.bottom}>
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
