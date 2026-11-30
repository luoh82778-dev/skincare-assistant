import { useEffect, useRef, useState } from 'react'
import { BottomNav, type Tab } from './components/BottomNav'
import { AuthGate } from './pages/AuthGate'
import { Onboarding } from './pages/Onboarding'
import { ProfilePage } from './pages/ProfilePage'
import { SkinCheck } from './pages/SkinCheck'
import { Today } from './pages/Today'
import { Trend } from './pages/Trend'
import { todayKey } from './lib/date'
import { buildDemoLogs, DEMO_PROFILE } from './lib/demo'
import { apiMe } from './lib/api'
import {
  clearProfile,
  getCurrentUser,
  loadLogs,
  loadProfile,
  saveLogs,
  saveProfile,
  setCurrentUser,
  syncDataFromServer,
} from './lib/storage'
import type { DayLog, SkinProfile } from './types'

function emptyLog(date: string): DayLog {
  return {
    date,
    diet: [],
    mood: [],
    sleepHours: 0,
    exercise: false,
    exerciseMinutes: 0,
    skincare: [],
    feel: [],
    note: '',
  }
}

export default function App() {
  const [profile, setProfile] = useState<SkinProfile | null>(() => loadProfile())
  const [logs, setLogs] = useState<Record<string, DayLog>>(() => loadLogs())
  const [tab, setTab] = useState<Tab>('today')
  const [currentUser, setCurrentUserState] = useState<string | null>(() => getCurrentUser())
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  const [booting, setBooting] = useState(true)
  // 切换档案时，避免把上一个档案的 logs 写进新档案。
  const skipSave = useRef(false)

  // 启动时确认登录态：已登录则用服务端数据覆盖本地缓存，再渲染。
  useEffect(() => {
    let alive = true
    void (async () => {
      const me = await apiMe()
      if (!alive) return
      if (me) {
        setCurrentUser(me.name)
        setCurrentUserState(me.name)
        setAvatarUrl(me.avatar_url)
        skipSave.current = true
        await syncDataFromServer()
        setProfile(loadProfile())
        setLogs(loadLogs())
      } else if (getCurrentUser()) {
        // 浏览器还留着登录标记，但服务端会话已失效：回到未登录。
        setCurrentUser(null)
        setCurrentUserState(null)
        skipSave.current = true
        setProfile(loadProfile())
        setLogs(loadLogs())
      }
      setBooting(false)
    })()
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (booting) return
    if (skipSave.current) {
      skipSave.current = false
      return
    }
    saveLogs(logs)
  }, [logs, booting])

  // 登录 / 退出后重新读取该档案自己的档案与记录（已登录先拉云端）。
  const reloadForAccount = async (name: string | null, landing: Tab = 'profile') => {
    skipSave.current = true
    if (name) {
      const me = await apiMe()
      setCurrentUserState(name)
      setAvatarUrl(me?.avatar_url ?? null)
      await syncDataFromServer()
    } else {
      setCurrentUserState(null)
      setAvatarUrl(null)
    }
    setProfile(loadProfile())
    setLogs(loadLogs())
    setTab(landing)
  }

  if (booting) {
    return (
      <div className="boot-screen">
        <span className="boot-dot" />
        <p>小肤正在准备…</p>
      </div>
    )
  }

  // 未登录：先展示注册 / 登录页。
  if (!currentUser) {
    return <AuthGate onAuthed={(name) => reloadForAccount(name, 'today')} />
  }

  if (!profile) {
    const startDemo = () => {
      const demoProfile: SkinProfile = { ...DEMO_PROFILE, createdAt: new Date().toISOString() }
      const demoLogs = buildDemoLogs()
      saveProfile(demoProfile)
      saveLogs(demoLogs)
      setProfile(demoProfile)
      setLogs(demoLogs)
      setTab('today')
    }

    return (
      <Onboarding
        onDone={(nextProfile) => {
          saveProfile(nextProfile)
          setProfile(nextProfile)
        }}
        onDemo={startDemo}
      />
    )
  }

  const key = todayKey()
  const log = logs[key] ?? emptyLog(key)

  const updateLog = (patch: Partial<DayLog>) => {
    setLogs((previous) => ({
      ...previous,
      [key]: { ...(previous[key] ?? emptyLog(key)), ...patch },
    }))
  }

  return (
    <div className="app">
      <main className={`page${tab === 'today' ? ' chat-page' : ''}`}>
        {tab === 'today' && (
          <Today profile={profile} log={log} onChange={updateLog} userAvatar={avatarUrl} />
        )}
        {tab === 'skincheck' && (
          <SkinCheck profile={profile} log={log} onChange={updateLog} />
        )}
        {tab === 'trend' && (
          <Trend
            onGoCheck={() => setTab('skincheck')}
            onDeleteDay={(date) =>
              setLogs((previous) => {
                if (!(date in previous)) return previous
                const next = { ...previous }
                delete next[date]
                return next
              })
            }
          />
        )}
        {tab === 'profile' && (
          <ProfilePage
            profile={profile}
            logs={logs}
            currentUser={currentUser}
            avatarUrl={avatarUrl}
            onAvatarChange={setAvatarUrl}
            onClear={() => setLogs({})}
            onReset={() => {
              clearProfile()
              setProfile(null)
              setTab('today')
            }}
            onAccountChanged={reloadForAccount}
            onAccountDeleted={() => {
              skipSave.current = true
              setCurrentUserState(null)
              setAvatarUrl(null)
              setProfile(null)
              setLogs({})
              setTab('today')
            }}
          />
        )}
      </main>
      <BottomNav tab={tab} onChange={setTab} />
    </div>
  )
}
