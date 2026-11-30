import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { BackendError } from '../../services/api/backend.js'
import { login, useAuthStore } from '../../services/auth.js'
import { Button } from '../base/Button.js'
import { IconDeepSeekLogo } from '../base/icons.js'
import styles from './LoginPage.module.css'

/** 登录页：登录成功前挡住整个应用 */
export const LoginPage = () => {
  const t = useTranslate()
  const restoreError = useAuthStore((state) => state.error)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const submit = async () => {
    const name = username.trim()
    if (!name || !password || submitting) {
      return
    }
    setSubmitting(true)
    setFailure(null)
    try {
      await login(name, password)
    } catch (error) {
      if (error instanceof BackendError && error.status === 401) {
        setFailure(t('loginInvalidCredentials'))
      } else if (error instanceof BackendError && error.status === 0) {
        setFailure(t('loginNetworkError'))
      } else {
        setFailure(error instanceof Error ? error.message : t('loginFailed'))
      }
    } finally {
      setSubmitting(false)
    }
  }

  const message = failure ?? restoreError

  return (
    <div className={styles.page}>
      <form
        className={styles.card}
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <div className={styles.brand}>
          <IconDeepSeekLogo size={48} />
          <div className={styles.brandName}>
            {t('appName')}
            <span className={styles.brandBy}>{t('appNameBy')}</span>
          </div>
        </div>
        <label className={styles.field}>
          <span className={styles.label}>{t('loginUsername')}</span>
          <input
            className={styles.input}
            type="text"
            value={username}
            autoComplete="username"
            autoFocus
            spellCheck={false}
            onChange={(event) => setUsername(event.target.value)}
          />
        </label>
        <label className={styles.field}>
          <span className={styles.label}>{t('loginPassword')}</span>
          <input
            className={styles.input}
            type="password"
            value={password}
            autoComplete="current-password"
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {message ? (
          <p className={styles.error} role="alert">
            {message}
          </p>
        ) : null}
        <Button type="submit" size="l" block disabled={submitting}>
          {submitting ? t('loginSubmitting') : t('loginSubmit')}
        </Button>
      </form>
    </div>
  )
}
