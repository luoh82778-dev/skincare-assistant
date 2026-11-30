import { useState, type FormEvent } from 'react'
import { login, register, resetPassword } from '../lib/auth'

// 打开应用的第一屏：未登录时先注册 / 登录 / 找回密码，再进入问卷或主页。
export function AuthGate({ onAuthed }: { onAuthed: (name: string) => void | Promise<void> }) {
  const [mode, setMode] = useState<'register' | 'login' | 'reset'>('register')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [recoveryInput, setRecoveryInput] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // 注册成功后先展示恢复码，用户确认保存再进入。
  const [issuedCode, setIssuedCode] = useState<string | null>(null)
  const [doneName, setDoneName] = useState('')
  const [copied, setCopied] = useState(false)

  const switchMode = (next: 'register' | 'login' | 'reset') => {
    setMode(next)
    setError(null)
    setNotice(null)
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    setNotice(null)

    if (mode === 'reset') {
      const message = await resetPassword(name, recoveryInput, password)
      if (message) {
        setError(message)
        setBusy(false)
        return
      }
      setMode('login')
      setPassword('')
      setRecoveryInput('')
      setNotice('密码已重置，请用新密码登录')
      setBusy(false)
      return
    }

    if (mode === 'login') {
      const message = await login(name, password)
      if (message) {
        setError(message)
        setBusy(false)
        return
      }
      await onAuthed(name.trim())
      setBusy(false)
      return
    }

    const result = await register(name, password)
    if ('error' in result) {
      setError(result.error)
      setBusy(false)
      return
    }
    setIssuedCode(result.recoveryCode)
    setDoneName(name.trim())
    setBusy(false)
  }

  // 注册成功后的恢复码展示页。
  if (issuedCode) {
    return (
      <div className="auth-screen">
        <div className="auth-card">
          <div className="auth-brand">
            <img className="auth-logo" src="/xiaofu.png" alt="小肤" />
            <h1>记下你的恢复码</h1>
            <p>忘记密码时要靠它找回账号。请复制保存好，这个码之后不会再显示。</p>
          </div>
          <div className="recovery-code">{issuedCode}</div>
          <button
            type="button"
            className="ghost-sm-btn recovery-copy"
            onClick={() => {
              void navigator.clipboard?.writeText(issuedCode)
              setCopied(true)
            }}
          >
            {copied ? '已复制' : '复制恢复码'}
          </button>
          <button type="button" className="primary-btn" onClick={() => void onAuthed(doneName)}>
            我已保存，进入
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div className="auth-brand">
          <img className="auth-logo" src="/xiaofu.png" alt="小肤" />
          <h1>某种皮肤</h1>
          <p>
            {mode === 'reset'
              ? '用注册时给你的恢复码，重新设置一个新密码。'
              : '登录后，档案、记录和测肤结果会保存到云端，换设备登录同一账号即可同步。'}
          </p>
        </div>

        {mode === 'reset' ? (
          <p className="auth-sub">找回密码</p>
        ) : (
          <div className="account-tabs">
            <button
              type="button"
              className={`account-tab${mode === 'register' ? ' active' : ''}`}
              onClick={() => switchMode('register')}
            >
              注册
            </button>
            <button
              type="button"
              className={`account-tab${mode === 'login' ? ' active' : ''}`}
              onClick={() => switchMode('login')}
            >
              登录
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <label className="field">
            <span>用户名</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="比如 小林"
              autoComplete="username"
              spellCheck={false}
              maxLength={20}
            />
          </label>

          {mode === 'reset' && (
            <label className="field">
              <span>恢复码</span>
              <input
                value={recoveryInput}
                onChange={(event) => setRecoveryInput(event.target.value)}
                placeholder="ABCD-EFGH"
                autoComplete="off"
                spellCheck={false}
              />
            </label>
          )}

          <label className="field">
            <span>{mode === 'reset' ? '新密码' : '密码'}</span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={mode === 'login' ? '输入密码' : '至少 4 位'}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              spellCheck={false}
            />
          </label>

          {notice && <p className="sheet-ok">{notice}</p>}
          {error && <p className="sheet-error">{error}</p>}

          <button type="submit" className="primary-btn" disabled={busy}>
            {busy
              ? '处理中…'
              : mode === 'login'
                ? '登录'
                : mode === 'reset'
                  ? '重置密码'
                  : '注册并进入'}
          </button>
        </form>

        <div className="auth-foot">
          {mode === 'reset' ? (
            <button type="button" className="auth-link" onClick={() => switchMode('login')}>
              返回登录
            </button>
          ) : (
            <button type="button" className="auth-link" onClick={() => switchMode('reset')}>
              忘记密码？
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
