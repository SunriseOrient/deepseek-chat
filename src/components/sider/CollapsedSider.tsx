import {
  IconDeepSeekWhaleMark,
  IconPanelLeftOutline16,
  IconSearchOutline16,
  NewChatIcon,
} from '../base/icons.js'
import { useTranslate } from '../../i18n/index.js'
import { setSiderCollapsed } from '../../services/settings.js'
import { newChat } from '../../services/chat/store.js'
import { IconButton } from '../base/IconButton.js'
import { openConversationSearch } from '../search/conversationSearchState.js'
import styles from './Sider.module.css'

/** 收起后左上角的按钮组：品牌小鲸鱼 + 展开 / 搜索 / 新对话 */
export const CollapsedSider = () => {
  const t = useTranslate()
  return (
    <div className={styles.collapsed}>
      <span className={styles.collapsedLogo}>
        <IconDeepSeekWhaleMark />
      </span>
      <div className={styles.collapsedGroup}>
        <IconButton
          size="m"
          tone="primary"
          icon={<IconPanelLeftOutline16 />}
          tooltip={t('expandSiderbarButton')}
          onClick={() => setSiderCollapsed(false)}
        />
        <IconButton
          size="m"
          tone="primary"
          icon={<IconSearchOutline16 />}
          tooltip={t('searchChats')}
          onClick={() => openConversationSearch()}
        />
        <IconButton
          size="m"
          tone="primary"
          icon={<NewChatIcon />}
          tooltip={t('newChat')}
          onClick={newChat}
        />
      </div>
    </div>
  )
}
