import type { ChatMessage, DayLog, LLMConfig, SkinDiagnosis, SkinProfile } from '../types'
import { todayKey } from './date'
import { apiFetchData, apiPutData, type DataField } from './api'

// 本地 localStorage 仍然按档案分区，作为「离线缓存」：
// 登录后以服务端数据为准（syncDataFromServer 覆盖本地），未登录/断网时读本地。
// 未登录时用 fuji.<key>，登录后用 fuji.u.<档案>. <key>。
const PROFILE_KEY = 'profile.v1'
const LOGS_KEY = 'logs.v1'
const CHAT_KEY = 'chat.v1'
const LLM_KEY = 'llm.v1'
const LLM_SESSION_KEY = 'llm.session.v1'
const DIAGNOSIS_KEY = 'diagnosis.v1'
// 聊天里提到的原话词（如「蛋糕」「心情不好」），只用于展示，不同步云端。
const MENTIONS_KEY = 'mentions.v1'
// 记录哪些日期已经用大模型生成过主动问候，一天只生成一次，避免重复请求。
const AI_GREETING_KEY = 'greeting.ai.v1'

const CURRENT_USER_KEY = 'fuji.auth.current.v1'

let currentUser: string | null = null
let userLoaded = false

function ensureUser(): void {
  if (userLoaded) return
  userLoaded = true
  try {
    currentUser = localStorage.getItem(CURRENT_USER_KEY)
  } catch {
    currentUser = null
  }
}

export function getCurrentUser(): string | null {
  ensureUser()
  return currentUser
}

export function setCurrentUser(name: string | null): void {
  ensureUser()
  currentUser = name
  try {
    if (name) localStorage.setItem(CURRENT_USER_KEY, name)
    else localStorage.removeItem(CURRENT_USER_KEY)
  } catch {
    // 存储不可用时只保留内存态
  }
}

function scoped(key: string): string {
  const user = getCurrentUser()
  return user ? `fuji.u.${encodeURIComponent(user)}.${key}` : `fuji.${key}`
}

// ---------- 云端同步 ----------
// 每个字段一个防抖定时器：本地改动后 400ms 合并推送一次，避免频繁请求。
const pushTimers: Partial<Record<DataField, number>> = {}

function schedulePush(field: DataField, value: unknown): void {
  // 未登录时只写本地缓存，不上传。
  if (!getCurrentUser()) return
  const existing = pushTimers[field]
  if (existing) window.clearTimeout(existing)
  pushTimers[field] = window.setTimeout(() => {
    delete pushTimers[field]
    void apiPutData(field, value)
  }, 400)
}

// 登录后从服务端拉取完整快照，覆盖本地缓存。返回是否有拿到数据。
export async function syncDataFromServer(): Promise<boolean> {
  if (!getCurrentUser()) return false
  const data = await apiFetchData()
  if (!data) return false
  try {
    if (data.profile) localStorage.setItem(scoped(PROFILE_KEY), JSON.stringify(data.profile))
    else localStorage.removeItem(scoped(PROFILE_KEY))
    localStorage.setItem(scoped(LOGS_KEY), JSON.stringify(data.logs ?? {}))
    localStorage.setItem(scoped(DIAGNOSIS_KEY), JSON.stringify(data.diagnosis ?? {}))
    // 服务端早期版本把空聊天返回成 []，写进本地会让按日期写入失效，这里统一纠正成对象。
    const chatValue =
      data.chat && typeof data.chat === 'object' && !Array.isArray(data.chat) ? data.chat : {}
    localStorage.setItem(scoped(CHAT_KEY), JSON.stringify(chatValue))
  } catch {
    // 存储不可用时仅保留内存态
  }
  return true
}

export function loadProfile(): SkinProfile | null {
  try {
    const raw = localStorage.getItem(scoped(PROFILE_KEY))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Omit<SkinProfile, 'skinType'> & {
      skinType: SkinProfile['skinType'] | 'combo'
    }
    // 旧版只有「混合皮」，读取时按水润分转成混油或混干，避免旧档案无法显示。
    if (parsed.skinType === 'combo') {
      return {
        ...parsed,
        skinType: parsed.scores.hydration < 50 ? 'combo-dry' : 'combo-oily',
      }
    }
    return parsed as SkinProfile
  } catch {
    return null
  }
}

export function saveProfile(profile: SkinProfile): void {
  localStorage.setItem(scoped(PROFILE_KEY), JSON.stringify(profile))
  schedulePush('profile', profile)
}

export function clearProfile(): void {
  localStorage.removeItem(scoped(PROFILE_KEY))
  schedulePush('profile', null)
}

export function loadLogs(): Record<string, DayLog> {
  try {
    const raw = localStorage.getItem(scoped(LOGS_KEY))
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, DayLog>
    // 兼容早期没有心情字段的记录，避免旧数据读出来是 undefined。
    const logs: Record<string, DayLog> = {}
    for (const [key, log] of Object.entries(parsed)) {
      logs[key] = { ...log, mood: log.mood ?? [] }
    }
    return logs
  } catch {
    return {}
  }
}

export function saveLogs(logs: Record<string, DayLog>): void {
  localStorage.setItem(scoped(LOGS_KEY), JSON.stringify(logs))
  schedulePush('logs', logs)
}

export interface StoredMention {
  field: 'diet' | 'mood' | 'skincare' | 'feel'
  id: string
  word: string
}

export function loadMentions(): Record<string, StoredMention[]> {
  try {
    const raw = localStorage.getItem(scoped(MENTIONS_KEY))
    return raw ? (JSON.parse(raw) as Record<string, StoredMention[]>) : {}
  } catch {
    return {}
  }
}

function writeMentions(all: Record<string, StoredMention[]>): void {
  localStorage.setItem(scoped(MENTIONS_KEY), JSON.stringify(all))
}

// 同一条记录里同一个 id 只保留第一次说到的词，避免「甜」和「蛋糕」重复。
export function addMentions(date: string, list: StoredMention[]): void {
  const all = loadMentions()
  const existing = all[date] ?? []
  const merged = [...existing]
  for (const item of list) {
    if (!merged.some((old) => old.field === item.field && old.id === item.id)) {
      merged.push(item)
    }
  }
  all[date] = merged
  writeMentions(all)
}

export function removeMention(date: string, field: string, id: string): void {
  const all = loadMentions()
  const existing = all[date]
  if (!existing) return
  all[date] = existing.filter((item) => !(item.field === field && item.id === id))
  writeMentions(all)
}

export function hasAiGreeting(date: string): boolean {
  try {
    const raw = localStorage.getItem(scoped(AI_GREETING_KEY))
    return raw === date
  } catch {
    return false
  }
}

export function markAiGreeting(date: string): void {
  try {
    localStorage.setItem(scoped(AI_GREETING_KEY), date)
  } catch {
    // 存储不可用时忽略即可，最多是下次多请求一次。
  }
}

export function loadChat(): Record<string, ChatMessage[]> {
  try {
    const raw = localStorage.getItem(scoped(CHAT_KEY))
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    // 兼容历史脏数据：早版本云端把空聊天存成了 []，按日期写入会丢失，这里强制纠正成对象。
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return parsed as Record<string, ChatMessage[]>
  } catch {
    return {}
  }
}

// 聊天照片的存储预算（按字符数估算）：localStorage 有配额上限，
// 云端 /api/data/chat 单次请求也限制 2MB，所以照片按「从新到旧」保留，
// 超出预算的旧照片只留文字，避免整个聊天同步静默失败。
const CHAT_IMAGE_BUDGET = 1_200_000

function stripChatImages(chat: Record<string, ChatMessage[]>): Record<string, ChatMessage[]> {
  const textOnly: Record<string, ChatMessage[]> = {}
  for (const [date, list] of Object.entries(chat)) {
    textOnly[date] = list.map((message) =>
      message.image
        ? {
            id: message.id,
            role: message.role,
            text: message.text || '［图片］',
            evidence: message.evidence,
          }
        : message,
    )
  }
  return textOnly
}

// 保留预算内的照片，超出的退化成文字占位。
function withStoredImages(chat: Record<string, ChatMessage[]>): Record<string, ChatMessage[]> {
  let budget = CHAT_IMAGE_BUDGET
  const dates = Object.keys(chat).sort()
  const result: Record<string, ChatMessage[]> = {}

  // 从最新的一天、最新的一条往前数，新照片优先保留。
  for (let d = dates.length - 1; d >= 0; d -= 1) {
    const date = dates[d]
    const list = chat[date]
    const next: ChatMessage[] = new Array(list.length)
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const message = list[i]
      if (message.image && message.image.length <= budget) {
        budget -= message.image.length
        next[i] = message
      } else if (message.image) {
        next[i] = {
          id: message.id,
          role: message.role,
          text: message.text || '［图片］',
          evidence: message.evidence,
        }
      } else {
        next[i] = message
      }
    }
    result[date] = next
  }
  return result
}

export function saveChat(chat: Record<string, ChatMessage[]>): void {
  const slim = withStoredImages(chat)
  try {
    localStorage.setItem(scoped(CHAT_KEY), JSON.stringify(slim))
    schedulePush('chat', slim)
  } catch {
    // 配额真的不够时彻底放弃照片，至少保证文字记录不丢。
    const textOnly = stripChatImages(slim)
    try {
      localStorage.setItem(scoped(CHAT_KEY), JSON.stringify(textOnly))
      schedulePush('chat', textOnly)
    } catch {
      // 存储不可用时只保留内存态。
    }
  }
}

function readConfig(storage: Storage, key: string): LLMConfig | null {
  try {
    const raw = storage.getItem(key)
    return raw ? (JSON.parse(raw) as LLMConfig) : null
  } catch {
    return null
  }
}

// Key 默认只放 sessionStorage：关掉标签页就失效；只有用户勾选「记住这台设备」才写入 localStorage。
// 每个档案的 Key 分开保存，登录后自动读取该档案自己的 Key。
export function loadLLMConfig(): LLMConfig | null {
  return (
    readConfig(sessionStorage, scoped(LLM_SESSION_KEY)) ?? readConfig(localStorage, scoped(LLM_KEY))
  )
}

export function isLLMRemembered(): boolean {
  return readConfig(localStorage, scoped(LLM_KEY)) !== null
}

export function saveLLMConfig(config: LLMConfig, remember: boolean): void {
  if (remember) {
    localStorage.setItem(scoped(LLM_KEY), JSON.stringify(config))
    sessionStorage.removeItem(scoped(LLM_SESSION_KEY))
    return
  }
  sessionStorage.setItem(scoped(LLM_SESSION_KEY), JSON.stringify(config))
  localStorage.removeItem(scoped(LLM_KEY))
}

export function clearLLMConfig(): void {
  localStorage.removeItem(scoped(LLM_KEY))
  sessionStorage.removeItem(scoped(LLM_SESSION_KEY))
}

// 测肤结果按日期保存，用于绘制皮肤状态变化曲线。
// 兼容旧格式：之前只存过一条对象，读取时归到它检测那一天。
export function loadDiagnosisHistory(): Record<string, SkinDiagnosis> {
  try {
    const raw = localStorage.getItem(scoped(DIAGNOSIS_KEY))
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && 'issues' in parsed) {
      const single = parsed as SkinDiagnosis
      const key = todayKey(new Date(single.detectedAt))
      return { [key]: single }
    }
    return (parsed ?? {}) as Record<string, SkinDiagnosis>
  } catch {
    return {}
  }
}

export function saveDiagnosisForDate(date: string, diagnosis: SkinDiagnosis): void {
  const history = loadDiagnosisHistory()
  history[date] = diagnosis
  localStorage.setItem(scoped(DIAGNOSIS_KEY), JSON.stringify(history))
  schedulePush('diagnosis', history)
}

// 删除某一天的测肤记录，趋势曲线会同步变化。
export function removeDiagnosisForDate(date: string): void {
  const history = loadDiagnosisHistory()
  if (!(date in history)) return
  delete history[date]
  localStorage.setItem(scoped(DIAGNOSIS_KEY), JSON.stringify(history))
  schedulePush('diagnosis', history)
}

export function loadLatestDiagnosis(): SkinDiagnosis | null {
  const history = loadDiagnosisHistory()
  const keys = Object.keys(history).sort()
  return keys.length > 0 ? history[keys[keys.length - 1]] : null
}

// 删除某个档案在本机的全部数据。
export function purgeUserData(name: string): void {
  const prefix = `fuji.u.${encodeURIComponent(name)}.`
  try {
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i)
      if (key && key.startsWith(prefix)) keys.push(key)
    }
    keys.forEach((key) => localStorage.removeItem(key))
    sessionStorage.removeItem(`${prefix}${LLM_SESSION_KEY}`)
  } catch {
    // 存储不可用时忽略
  }
}
