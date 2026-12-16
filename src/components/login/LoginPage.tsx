import clsx from 'clsx'
import { useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { BackendError } from '../../services/api/backend.js'
import { login, useAuthStore } from '../../services/auth.js'
import { useSettings } from '../../services/settings.js'
import { IconDeepSeekLogo } from '../base/icons.js'
import styles from './LoginPage.module.css'

/** 协议链接：按语言指向 DeepSeek 官方条款页 */
const AGREEMENT_LINKS = {
  'zh-CN': {
    terms: 'https://cdn.deepseek.com/policies/zh-CN/deepseek-terms-of-use.html',
    privacy: 'https://cdn.deepseek.com/policies/zh-CN/deepseek-privacy-policy.html',
  },
  'en-US': {
    terms: 'https://cdn.deepseek.com/policies/en-US/deepseek-terms-of-use.html',
    privacy: 'https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html',
  },
}

/** 登录页：登录成功前挡住整个应用，视觉对齐 DeepSeek 官网 */
export const LoginPage = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const restoreError = useAuthStore((state) => state.error)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  // 字段级错误紧贴输入框下方展示，与官网一致
  const [usernameError, setUsernameError] = useState<string | null>(null)
  const [passwordError, setPasswordError] = useState<string | null>(null)
  // 其余错误（网络、未知异常）统一放在输入框下方
  const [failure, setFailure] = useState<string | null>(null)
  const usernameRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)

  const submit = async () => {
    const name = username.trim()
    if (submitting) {
      return
    }
    // 先做本地校验，字段错误就近提示并把焦点移到出错的输入框
    if (!name) {
      setUsernameError(t('loginUsernameRequired'))
      setPasswordError(null)
      usernameRef.current?.focus()
      return
    }
    if (!password) {
      setUsernameError(null)
      setPasswordError(t('loginPasswordRequired'))
      passwordRef.current?.focus()
      return
    }
    setUsernameError(null)
    setPasswordError(null)
    setFailure(null)
    setSubmitting(true)
    try {
      await login(name, password)
    } catch (error) {
      if (error instanceof BackendError && error.status === 401) {
        setPasswordError(t('loginInvalidCredentials'))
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
  const links = AGREEMENT_LINKS[locale]

  return (
    <div className={styles.page}>
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <div className={styles.brand}>
          <IconDeepSeekLogo size={34} />
          <span className={styles.wordmark}>{t('appName')}</span>
        </div>
        <div className={styles.field}>
          <input
            ref={usernameRef}
            className={clsx(styles.input, usernameError && styles.inputInvalid)}
            type="text"
            value={username}
            aria-label={t('loginUsername')}
            aria-invalid={Boolean(usernameError)}
            placeholder={t('loginUsernamePlaceholder')}
            autoComplete="username"
            autoFocus
            spellCheck={false}
            onChange={(event) => {
              setUsername(event.target.value)
              setUsernameError(null)
            }}
          />
          {usernameError ? (
            <p className={styles.fieldError} role="alert">
              {usernameError}
            </p>
          ) : null}
        </div>
        <div className={styles.field}>
          <div className={clsx(styles.inputGroup, passwordError && styles.inputGroupInvalid)}>
            <input
              ref={passwordRef}
              className={styles.inputInner}
              type={showPassword ? 'text' : 'password'}
              value={password}
              aria-label={t('loginPassword')}
              aria-invalid={Boolean(passwordError)}
              placeholder={t('loginPasswordPlaceholder')}
              autoComplete="current-password"
              onChange={(event) => {
                setPassword(event.target.value)
                setPasswordError(null)
              }}
            />
            <span className={styles.inputDivider} aria-hidden="true" />
            <button
              className={styles.inputAction}
              type="button"
              onClick={() => setShowPassword((value) => !value)}
            >
              {showPassword ? t('loginHidePassword') : t('loginShowPassword')}
            </button>
          </div>
          {passwordError ? (
            <p className={styles.fieldError} role="alert">
              {passwordError}
            </p>
          ) : null}
        </div>
        {message ? (
          <p className={styles.error} role="alert">
            {message}
          </p>
        ) : null}
        <p className={styles.notice}>
          {t('loginAgreementPrefix')}{' '}
          <a href={links.terms} target="_blank" rel="noreferrer noopener">
            {t('loginAgreementTerms')}
          </a>{' '}
          {t('loginAgreementAnd')}{' '}
          <a href={links.privacy} target="_blank" rel="noreferrer noopener">
            {t('loginAgreementPrivacy')}
          </a>
          {t('loginAgreementSuffix')}
        </p>
        <button className={styles.submit} type="submit" disabled={submitting}>
          {submitting ? t('loginSubmitting') : t('loginSubmit')}
        </button>
        <div className={styles.footer}>
          <span>{t('appName')}</span>
          <span className={styles.footerDivider} aria-hidden="true">
            |
          </span>
          <span className={styles.footerBy}>{t('appNameBy')}</span>
        </div>
      </form>
    </div>
  )
}
