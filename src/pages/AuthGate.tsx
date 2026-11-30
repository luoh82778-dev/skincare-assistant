import { useState, type FormEvent } from 'react'
import { login, register } from '../lib/auth'

// 打开应用的第一屏：未登录时先注册 / 登录，再进入问卷或主页。
export function AuthGate({ onAuthed }: { onAuthed: (name: string) => void | Promise<void> }) {
  const [mode, setMode] = useState<'login' | 'register'>('register')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    const message = mode === 'login' ? await login(name, password) : await register(name, password)
    if (message) {
      setBusy(false)
      setError(message)
      return
    }
    await onAuthed(name.trim())
    setBusy(false)
  }

  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div className="auth-brand">
          <img className="auth-logo" src="/xiaofu.png" alt="小肤" />
          <h1>某种皮肤</h1>
          <p>登录后，档案、记录和测肤结果会保存到云端，换设备登录同一账号即可同步。</p>
        </div>

        <div className="account-tabs">
          <button
            type="button"
            className={`account-tab${mode === 'register' ? ' active' : ''}`}
            onClick={() => {
              setMode('register')
              setError(null)
            }}
          >
            注册
          </button>
          <button
            type="button"
            className={`account-tab${mode === 'login' ? ' active' : ''}`}
            onClick={() => {
              setMode('login')
              setError(null)
            }}
          >
            登录
          </button>
        </div>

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

          <label className="field">
            <span>密码</span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={mode === 'register' ? '至少 4 位' : '输入密码'}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              spellCheck={false}
            />
          </label>

          {error && <p className="sheet-error">{error}</p>}

          <button type="submit" className="primary-btn" disabled={busy}>
            {busy ? '处理中…' : mode === 'login' ? '登录' : '注册并进入'}
          </button>
        </form>
      </div>
    </div>
  )
}
