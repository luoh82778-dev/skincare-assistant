import { useRef, useState, type ChangeEvent } from 'react'
import type { DayLog, SkinProfile } from '../types'
import { RadarChart } from '../components/RadarChart'
import { AccountSheet } from '../components/AccountSheet'
import { ChatHistory } from '../components/ChatHistory'
import { logout } from '../lib/auth'
import { apiDeleteAccount, apiRegenerateRecovery, apiUploadAvatar } from '../lib/api'
import { compressImage } from '../lib/vision'
import { overallLabel, overallScore } from '../lib/profile'
import { loadDiagnosisHistory, purgeUserData } from '../lib/storage'
import { scoreDiagnosis } from '../lib/trend'
import {
  getScoreLevel,
  CONCERN_LABEL,
  SCORE_ROWS,
  SKIN_TYPE_DESC,
  SKIN_TYPE_LABEL,
} from '../lib/labels'

export function ProfilePage({
  profile,
  logs,
  currentUser,
  avatarUrl,
  onAvatarChange,
  onReset,
  onClear,
  onAccountChanged,
  onAccountDeleted,
}: {
  profile: SkinProfile
  logs: Record<string, DayLog>
  currentUser: string | null
  avatarUrl: string | null
  onAvatarChange: (url: string) => void
  onReset: () => void
  onClear: () => void
  onAccountChanged: (name: string | null) => void | Promise<void>
  onAccountDeleted: () => void
}) {
  const recordDays = Object.keys(logs).length
  // 皮肤总得分 = 已记录天数的每日测肤得分均分；还没测过肤时回退到问卷估算。
  const dailyScores = Object.values(loadDiagnosisHistory()).map(scoreDiagnosis)
  const skinScore =
    dailyScores.length > 0
      ? Math.round(dailyScores.reduce((sum, value) => sum + value, 0) / dailyScores.length)
      : overallScore(profile.scores)
  const [accountOpen, setAccountOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [avatarError, setAvatarError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [recovering, setRecovering] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const handleReset = () => {
    const ok = window.confirm('重新做问卷会覆盖当前的肤质档案，但会保留所有记录。确定继续吗？')
    if (ok) onReset()
  }

  const handleClear = () => {
    const ok = window.confirm('清空后所有饮食、作息和皮肤记录都会被删除，且无法恢复。确定吗？')
    if (ok) onClear()
  }

  const handleLogout = () => {
    const ok = window.confirm('退出后会回到本机默认档案，账号数据仍保留在服务器。确定退出吗？')
    if (!ok) return
    logout()
    void onAccountChanged(null)
  }

  // 注销账号：二次确认 + 密码校验，成功后删除云端与本地数据并回到登录页。
  const handleDeleteAccount = async () => {
    if (!currentUser) return
    const ok = window.confirm('注销账号会永久删除你的档案、所有记录和测肤数据，且无法恢复。确定继续吗？')
    if (!ok) return
    const password = window.prompt('请输入密码确认注销：')
    if (password === null) return
    if (!password) {
      setAvatarError('请输入密码后再注销')
      return
    }
    setDeleting(true)
    setAvatarError(null)
    try {
      await apiDeleteAccount(password)
      purgeUserData(currentUser)
      logout()
      onAccountDeleted()
    } catch (error) {
      setAvatarError(error instanceof Error ? error.message : '注销失败，稍后再试')
    } finally {
      setDeleting(false)
    }
  }

  // 给老账号补发/重置找回用的恢复码，成功后直接展示给用户保存。
  const handleRegenerateRecovery = async () => {
    if (!currentUser) return
    const ok = window.confirm('生成新恢复码后，旧恢复码会立即失效。确定吗？')
    if (!ok) return
    setRecovering(true)
    setAvatarError(null)
    try {
      const code = await apiRegenerateRecovery()
      window.alert(`你的新恢复码：${code}\n请妥善保存，忘记密码时用它找回。`)
    } catch (error) {
      setAvatarError(error instanceof Error ? error.message : '生成失败，稍后再试')
    } finally {
      setRecovering(false)
    }
  }

  // 选图后：压缩到 256px 上传，成功即更新头像并刷新展示，无二次保存。
  const handleAvatarFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setAvatarError('请选择图片文件')
      return
    }
    setUploading(true)
    setAvatarError(null)
    try {
      const dataUrl = await compressImage(file, 256, 0.8)
      const url = await apiUploadAvatar(dataUrl)
      onAvatarChange(url)
    } catch (error) {
      setAvatarError(error instanceof Error ? error.message : '上传失败，请重试')
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="page-inner">
      <header className="page-head">
        <div>
          <p className="eyebrow">个人档案</p>
          <h1>我的肤质</h1>
        </div>
      </header>

      <section className="section">
        <div className="section-head">
          <h2>档案账号</h2>
        </div>
        <div className="card">
          {currentUser ? (
            <>
              <div className="account-row">
                {avatarUrl ? (
                  <img className="account-avatar" src={avatarUrl} alt={currentUser} />
                ) : (
                  <span className="account-avatar" aria-hidden="true">
                    {currentUser.slice(0, 1)}
                  </span>
                )}
                <div className="account-info">
                  <p className="account-name">{currentUser}</p>
                  <p className="account-hint">已登录 · 数据保存在服务器</p>
                </div>
              </div>

              <div className="avatar-upload">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={handleAvatarFile}
                />
                <button
                  type="button"
                  className="ghost-sm-btn"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}
                >
                  {uploading ? '上传中…' : avatarUrl ? '更换头像' : '上传头像'}
                </button>
                {avatarError && <p className="sheet-error">{avatarError}</p>}
              </div>

              <div className="account-actions">
                <button
                  type="button"
                  className="ghost-sm-btn"
                  onClick={() => setHistoryOpen(true)}
                >
                  历史问答
                </button>
                <button
                  type="button"
                  className="ghost-sm-btn"
                  onClick={() => setAccountOpen(true)}
                >
                  切换档案
                </button>
                <button type="button" className="ghost-sm-btn danger" onClick={handleLogout}>
                  退出登录
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="disclaimer">
                当前是本机默认档案，没有登录。登录后可以把记录和测肤结果保存到服务器，换设备也能继续用。
              </p>
              <div className="account-actions">
                <button
                  type="button"
                  className="primary-sm-btn"
                  onClick={() => setAccountOpen(true)}
                >
                  登录 / 创建档案
                </button>
              </div>
            </>
          )}
        </div>
      </section>

      <div className="card">
        <div className="profile-hero">
          <p className="eyebrow">皮肤总得分</p>
          <div className="score-hero">
            <span className="score-hero-num">{skinScore}</span>
            <span className="score-hero-total">/ 100</span>
          </div>
          <p className="score-hero-label">{overallLabel(skinScore)}</p>
          <h2>{SKIN_TYPE_LABEL[profile.skinType]}</h2>
          <p>{SKIN_TYPE_DESC[profile.skinType]}</p>
          <p className="score-hero-note">
            {dailyScores.length > 0
              ? `按已记录的 ${dailyScores.length} 天测肤平均`
              : '还没测过肤，先显示问卷估算值'}
          </p>
        </div>
        <RadarChart scores={profile.scores} />
        <div className="tag-row">
          {profile.concerns.map((concern) => (
            <span className="pill soft" key={concern}>
              {CONCERN_LABEL[concern]}
            </span>
          ))}
        </div>
      </div>

      <section className="section">
        <div className="section-head">
          <h2>你的皮肤特点</h2>
          <span>问卷估算 · 非医学检测</span>
        </div>
        <div className="card">
          <div className="score-list">
            {SCORE_ROWS.map((row) => (
              <div className="score-row" key={row.key}>
                <div className="score-top">
                  <span className="score-name">{row.label}</span>
                  <span className="score-val">
                    <b>{getScoreLevel(row, profile.scores[row.key])}</b> · {profile.scores[row.key]} 分
                  </span>
                </div>
                <div className="score-bar">
                  <span style={{ width: `${profile.scores[row.key]}%` }} />
                </div>
                <p className="score-hint">{row.hint}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <h2>记录与数据</h2>
        </div>
        <div className="card">
          <p className="disclaimer">
            已经记录了 {recordDays} 天。
            {currentUser
              ? '登录状态下数据保存在服务器，换设备登录同一账号即可同步。'
              : '当前未登录，数据只保存在这台设备的浏览器里，登录后可同步到服务器。'}
          </p>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <h2>关于建议</h2>
        </div>
        <div className="card">
          <p className="disclaimer">
            某种皮肤只提供生活方式与成分科普建议，不构成医疗诊断，也不推荐药物。若出现持续泛红、疼痛或大面积爆痘，请及时就医。
          </p>
        </div>
      </section>

      <div className="settings-actions">
        <button type="button" className="ghost-wide-btn" onClick={handleReset}>
          重新做肤质问卷
        </button>
        <button type="button" className="ghost-wide-btn danger" onClick={handleClear}>
          清空所有记录
        </button>
        {currentUser && (
          <button
            type="button"
            className="ghost-wide-btn"
            disabled={recovering}
            onClick={() => void handleRegenerateRecovery()}
          >
            {recovering ? '生成中…' : '重置找回恢复码'}
          </button>
        )}
        {currentUser && (
          <button
            type="button"
            className="ghost-wide-btn danger"
            disabled={deleting}
            onClick={() => void handleDeleteAccount()}
          >
            {deleting ? '注销中…' : '注销账号'}
          </button>
        )}
      </div>

      <AccountSheet
        open={accountOpen}
        currentUser={currentUser}
        onClose={() => setAccountOpen(false)}
        onChanged={(next) => {
          setAccountOpen(false)
          return onAccountChanged(next)
        }}
      />

      <ChatHistory open={historyOpen} onClose={() => setHistoryOpen(false)} />
    </div>
  )
}
