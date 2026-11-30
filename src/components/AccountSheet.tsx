import { useEffect, useState, type FormEvent } from 'react'
import { login, register } from '../lib/auth'

type Mode = 'login' | 'register'

export function AccountSheet({
  open,
  currentUser,
  onClose,
  onChanged,
}: {
  open: boolean
  currentUser: string | null
  onClose: () => void
  onChanged: (name: string | null) => void | Promise<void>
}) {
  const [mode, setMode] = useState<Mode>('login')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setMode('login')
    setName('')
    setPassword('')
    setError(null)
    setInfo(null)
    setBusy(false)
  }, [open])

  if (!open) return null

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    setInfo(null)
    const result = mode === 'login' ? await login(name, password) : await register(name, password)
    let message: string | null = null
    if (typeof result === 'string') message = result
    else if (result && 'error' in result) message = result.error
    if (message) {
      setBusy(false)
      setError(message)
      return
    }
    setPassword('')
    await onChanged(name.trim())
    if (result && typeof result === 'object' && 'recoveryCode' in result) {
      setInfo(`注册成功！你的恢复码是 ${result.recoveryCode}，忘记密码时用它找回，请一定记下来。`)
    }
    setBusy(false)
  }

  return (
    <div className="sheet-overlay" onClick={onClose} role="presentation">
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label="档案账号"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sheet-head">
          <h2>{currentUser ? '切换档案' : '登录 / 创建档案'}</h2>
          <button type="button" className="sheet-close" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </div>

        <p className="sheet-desc">
          登录后，档案、每日记录和测肤结果会保存在服务器上，换设备登录同一账号即可同步。API Key 仍只存在本机，不会上传。
        </p>

        <div className="account-tabs">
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
          <button
            type="button"
            className={`account-tab${mode === 'register' ? ' active' : ''}`}
            onClick={() => {
              setMode('register')
              setError(null)
            }}
          >
            创建档案
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <label className="field">
            <span>档案名</span>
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

          {info && <p className="sheet-ok">{info}</p>}
          {error && <p className="sheet-error">{error}</p>}

          <div className="sheet-actions">
            <button type="button" className="ghost-sm-btn" onClick={onClose}>
              取消
            </button>
            <button type="submit" className="primary-sm-btn" disabled={busy}>
              {busy ? '处理中…' : mode === 'login' ? '登录' : '创建并进入'}
            </button>
          </div>
        </form>

        {mode === 'register' && (
          <p className="account-note">
            新档案从空白开始：记录和测肤结果是独立的，需要重新填一遍肤质问卷。
          </p>
        )}
      </div>
    </div>
  )
}
