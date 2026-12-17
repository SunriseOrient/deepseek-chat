import clsx from 'clsx'
import { useEffect } from 'react'
import { useTranslate } from '../i18n/index.js'
import { useSettings } from '../services/settings.js'
import { useIsMobile, useMobileViewport, usePreventPageScroll } from './viewport.js'
import {
  bindChatPersistence,
  initChat,
  resetChat,
  retrySaveSessions,
  selectSession,
  useChatStore,
} from '../services/chat/store.js'
import { SearchPanel } from '../components/search/SearchPanel.js'
import { ConversationSearchModal } from '../components/search/ConversationSearchModal.js'
import { closeSearchPanel } from '../components/search/searchPanelState.js'
import { SessionView } from '../components/session/SessionView.js'
import { MobileHeader } from '../components/session/MobileHeader.js'
import { Welcome } from '../components/session/Welcome.js'
import { SettingsDialog } from '../components/settings/SettingsDialog.js'
import { Toast } from '../components/base/Toast.js'
import { showToast } from '../components/base/toastState.js'
import { onUploadNotice } from '../services/attachments.js'
import { LoginPage } from '../components/login/LoginPage.js'
import { restoreSession, useAuthStore } from '../services/auth.js'
import { Button } from '../components/base/Button.js'
import { stopReadAloud } from '../services/speech/readAloud.js'
import { CollapsedSider } from '../components/sider/CollapsedSider.js'
import { closeMobileSider, useMobileSider } from '../components/sider/mobileSiderState.js'
import { useMobileSiderSwipe } from '../components/sider/useMobileSiderSwipe.js'
import { MobileSider, Sider } from '../components/sider/Sider.js'
import styles from './App.module.css'

export const App = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const locale = useSettings((state) => state.locale)
  // 移动端侧边栏以独立抽屉管理开合状态
  const siderCollapsed = useSettings((state) => state.siderCollapsed) && !isMobile
  const ready = useChatStore((state) => state.ready)
  const initError = useChatStore((state) => state.initError)
  const saveError = useChatStore((state) => Object.values(state.sessionSaveErrors).some(Boolean))
  const importingHistory = useChatStore((state) => state.importingHistory)
  const session = useChatStore((state) =>
    state.activeId !== null && Object.hasOwn(state.sessionCache, state.activeId)
      ? state.sessionCache[state.activeId]
      : undefined
  )
  const sessionLoadError = useChatStore((state) =>
    state.activeId === null ? false : state.sessionLoadErrors[state.activeId] === true
  )
  const frameRef = useMobileViewport(isMobile)
  const streaming = useChatStore((state) =>
    state.activeId === null ? false : Object.hasOwn(state.streaming, state.activeId)
  )
  const activeId = useChatStore((state) => state.activeId)
  // 登录状态：未登录时只显示登录页，登录后才初始化会话
  const authStatus = useAuthStore((state) => state.status)
  const username = useAuthStore((state) => state.username)
  // 小屏菜单展开时主内容右移缩小成卡片，点击主内容可关闭菜单
  const mobileSiderOpen = useMobileSider((state) => state.open)
  // 小屏支持左边缘右滑打开、左滑关闭抽屉
  useMobileSiderSwipe(frameRef, isMobile && authStatus === 'authenticated')

  usePreventPageScroll(isMobile)

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  // 文件数、存储空间达到上限时，附件上只显示「上传失败」，原因用 toast 说明
  useEffect(() => onUploadNotice(showToast), [])
  useEffect(() => {
    if (!username) {
      return
    }
    return bindChatPersistence()
  }, [username])

  // 搜索结果面板只属于当前会话
  useEffect(closeSearchPanel, [activeId])
  // 切换会话时停止朗读
  useEffect(stopReadAloud, [activeId])
  // 移动端选中会话、切换布局后收起抽屉
  useEffect(closeMobileSider, [activeId, isMobile])

  // 启动时恢复登录态：有令牌就向服务端换回 AI 会话密钥
  useEffect(() => {
    void restoreSession()
  }, [])

  // 登录后（首次登录或换账号）清空旧数据并拉取当前账号的会话
  useEffect(() => {
    if (!username) {
      return
    }
    resetChat()
    void initChat()
  }, [username])

  // 恢复登录态期间显示加载态，避免登录页一闪而过
  if (authStatus === 'loading') {
    return (
      <div className={styles.loadingView}>
        <div className={styles.loadingState} role="status" aria-live="polite">
          <span>{t('sessionLoading')}</span>
        </div>
      </div>
    )
  }

  // 未登录只显示登录页
  if (authStatus !== 'authenticated') {
    return (
      <>
        <LoginPage />
        <Toast />
      </>
    )
  }

  return (
    <>
      <div ref={frameRef} className={styles.frame}>
        {isMobile ? (
          <MobileSider />
        ) : (
          <div
            className={clsx(styles.siderSlot, siderCollapsed && styles.siderSlotCollapsed)}
            aria-hidden={siderCollapsed}
          >
            <div className={styles.siderInner}>
              <Sider />
            </div>
          </div>
        )}
        <main
          data-mobile-main
          className={clsx(styles.main, isMobile && mobileSiderOpen && styles.mainShifted)}
          onClick={isMobile && mobileSiderOpen ? closeMobileSider : undefined}
        >
          <div className={styles.mainBackdrop} data-mobile-main-bg aria-hidden="true" />
          <div className={styles.mainInner} data-mobile-main-inner>
            {saveError ? (
              <div className={styles.saveError} role="alert">
                <span>{t('sessionSaveFailed')}</span>
                <Button
                  variant="outlined"
                  size="s"
                  disabled={importingHistory}
                  onClick={retrySaveSessions}
                >
                  {t('retry')}
                </Button>
              </div>
            ) : null}
            <div className={styles.content}>
              {siderCollapsed ? <CollapsedSider /> : null}
              {!ready || (activeId !== null && !session) ? (
                <div className={styles.loadingView}>
                  {isMobile ? <MobileHeader /> : null}
                  <div className={styles.loadingState} role="status" aria-live="polite">
                    <span>
                      {(!ready ? initError : sessionLoadError)
                        ? t(!ready ? 'sessionListLoadFailed' : 'sessionLoadFailed')
                        : t('sessionLoading')}
                    </span>
                    {(!ready ? initError : sessionLoadError) ? (
                      <Button
                        variant="outlined"
                        size="m"
                        onClick={() => {
                          if (!ready) {
                            void initChat()
                          } else if (activeId !== null) {
                            selectSession(activeId)
                          }
                        }}
                      >
                        {t('retry')}
                      </Button>
                    ) : null}
                  </div>
                </div>
              ) : session ? (
                <SessionView
                  session={session}
                  streaming={streaming}
                  siderCollapsed={siderCollapsed}
                />
              ) : (
                <Welcome />
              )}
            </div>
          </div>
        </main>
        <SearchPanel />
      </div>
      <SettingsDialog />
      <ConversationSearchModal />
      <Toast />
    </>
  )
}
