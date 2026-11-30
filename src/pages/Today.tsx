import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { ChatMessage, DayLog, Evidence, LLMConfig, SceneId, SkinProfile } from '../types'
import { composeReply, greetingMessage, mergeLog, parseMessage, parseMentions } from '../lib/chat'
import { askGreeting, askLLM, hasLLMConfig } from '../lib/llm'
import { AISettings } from '../components/AISettings'
import { QuickLog } from '../components/QuickLog'
import { SCENARIOS, type Scenario } from '../data/scenarios'
import { buildReminder } from '../lib/insight'
import {
  addMentions,
  clearLLMConfig,
  hasAiGreeting,
  loadChat,
  loadDiagnosisHistory,
  loadLLMConfig,
  loadMentions,
  markAiGreeting,
  removeMention,
  saveChat,
  saveLLMConfig,
  type StoredMention,
} from '../lib/storage'
import { formatCN, weekdayCN } from '../lib/date'
import { DIET_OPTIONS, FEEL_OPTIONS, MOOD_OPTIONS, SKINCARE_OPTIONS, SKIN_TYPE_LABEL } from '../lib/labels'

const EVIDENCE_TEXT: Record<Evidence, string> = {
  共识: '皮肤科共识',
  研究: '有研究支持',
  经验: '经验规则',
}

const DIET_LABEL = new Map(DIET_OPTIONS.map((item) => [item.id, item.label]))
const SKINCARE_LABEL = new Map(SKINCARE_OPTIONS.map((item) => [item.id, item.label]))
const FEEL_LABEL = new Map(FEEL_OPTIONS.map((item) => [item.id, item.label]))
const MOOD_LABEL = new Map(MOOD_OPTIONS.map((item) => [item.id, item.label]))

const makeId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

export function Today({
  profile,
  log,
  onChange,
  userAvatar,
}: {
  profile: SkinProfile
  log: DayLog
  onChange: (patch: Partial<DayLog>) => void
  userAvatar?: string | null
}) {
  const now = new Date()
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    const stored = loadChat()[log.date]
    return stored && stored.length > 0
      ? stored
      : [greetingMessage(profile, hasLLMConfig(loadLLMConfig()))]
  })
  const [typing, setTyping] = useState(false)
  const [config, setConfig] = useState<LLMConfig | null>(() => loadLLMConfig())
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [input, setInput] = useState('')
  const [quickOpen, setQuickOpen] = useState(false)
  // 聊天里说过的原话词，展示时优先用它（说「蛋糕」就显示「蛋糕」）。
  const [mentions, setMentions] = useState<StoredMention[]>(() => loadMentions()[log.date] ?? [])
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const chat = loadChat()
    chat[log.date] = messages
    saveChat(chat)
  }, [messages, log.date])

  useEffect(() => {
    setMentions(loadMentions()[log.date] ?? [])
  }, [log.date])

  // 配置了 API Key 时，打开当天页面主动关怀一次：让模型问候并询问心情。
  // 每天只做一次（markAiGreeting 记录日期），用户已经开始聊过就不再打扰。
  const greetedRef = useRef(false)
  useEffect(() => {
    if (!hasLLMConfig(config) || greetedRef.current) return
    if (hasAiGreeting(log.date)) return
    if (messages.some((message) => message.role === 'user')) return
    greetedRef.current = true
    void (async () => {
      const text = await askGreeting({ profile, config })
      if (!text) return
      markAiGreeting(log.date)
      setMessages((previous) =>
        previous.map((message) =>
          message.id === 'greeting' ? { ...message, text } : message,
        ),
      )
    })()
  }, [config, log.date, messages, profile])

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
  }, [messages, typing])

  const handleSaveConfig = (next: LLMConfig | null, remember: boolean) => {
    if (next) {
      saveLLMConfig(next, remember)
      setConfig(next)
    } else {
      clearLLMConfig()
      setConfig(null)
    }
    setSettingsOpen(false)
    setNotice(null)
  }

  const send = (raw: string, scene?: SceneId) => {
    const text = raw.trim()
    if (!text || typing) return

    setNotice(null)
    setMessages((previous) => [
      ...previous,
      { id: makeId(), role: 'user', text },
    ])

    const merged = mergeLog(log, parseMessage(text))
    onChange(merged)

    const found = parseMentions(text)
    if (found.length > 0) {
      addMentions(log.date, found)
      setMentions(loadMentions()[log.date] ?? [])
    }
    setTyping(true)

    const startedAt = Date.now()

    void (async () => {
      const fallback = composeReply(profile, merged, scene)
      let aiText: string | null = null

      if (hasLLMConfig(config)) {
        aiText = await askLLM({
          history: messages,
          userText: text,
          profile,
          log: merged,
          config,
        })
        if (!aiText) {
          setNotice('AI 请求失败，已切换成本地示例回复。可以检查一下 AI 设置。')
        }
      }

      const remaining = 450 - (Date.now() - startedAt)
      if (remaining > 0) {
        await new Promise((resolve) => window.setTimeout(resolve, remaining))
      }

      setMessages((previous) => [
        ...previous,
        {
          id: makeId(),
          role: 'assistant',
          text: aiText ?? fallback.text,
          evidence: fallback.evidence,
        },
      ])
      setTyping(false)
    })()
  }

  const runScenario = (scenario: Scenario) => {
    send(scenario.userText, scenario.id)
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    send(input)
    setInput('')
  }

  const connected = hasLLMConfig(config)
  // 主动提醒由本地规则算出，没有配置 API Key 也照常显示。
  const reminder = useMemo(() => buildReminder(loadDiagnosisHistory()), [log.date])

  // 当天记录回显：对话里提到的吃喝、护肤、皮肤感受会自动落到这里，方便核对和回看。
  // 点标签可以直接删掉，说错了不用再开「快速记录」。
  // 展示优先用用户原话（提到过「蛋糕」就显示「蛋糕」），没提过的用标准标签名。
  const wordFor = (field: StoredMention['field'], id: string, fallback: string) =>
    mentions.find((item) => item.field === field && item.id === id)?.word ?? fallback

  const removeFrom = (field: 'diet' | 'mood' | 'skincare' | 'feel', id: string) => {
    onChange({ [field]: log[field].filter((item) => item !== id) } as Partial<DayLog>)
    removeMention(log.date, field, id)
    setMentions(loadMentions()[log.date] ?? [])
  }
  const hasRecorded =
    log.diet.length > 0 ||
    log.mood.length > 0 ||
    log.skincare.length > 0 ||
    log.feel.length > 0 ||
    log.sleepHours > 0 ||
    log.exercise

  return (
    <div className="chat-screen">
      <header className="chat-head">
        <div>
          <p className="eyebrow">
            {formatCN(now)} · {weekdayCN(now)}
          </p>
          <h1>和小肤聊聊今天</h1>
        </div>
        <div className="chat-actions">
          <span className="pill">{SKIN_TYPE_LABEL[profile.skinType]}</span>
          <button
            type="button"
            className="icon-btn"
            aria-label="AI 设置"
            onClick={() => setSettingsOpen(true)}
          >
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
            </svg>
          </button>
        </div>
      </header>

      <div className="ai-status">
        <span className={`status-dot${connected ? ' on' : ''}`} />
        <span className="status-text">
          {connected && config ? `AI 已连接 · ${config.model}` : '示例模式 · 未配置 API Key'}
        </span>
        <button type="button" className="quicklog-btn" onClick={() => setQuickOpen(true)}>
          快速记录
        </button>
      </div>

      {reminder && (
        <div className={`today-reminder ${reminder.tone}`}>
          <p className="today-reminder-title">{reminder.title}</p>
          <p className="today-reminder-text">{reminder.text}</p>
        </div>
      )}

      {hasRecorded && (
        <div className="today-recorded">
          <p className="today-recorded-head">
            今天已记录 <span>聊天里说到的会自动打上标签，点一下可以删掉</span>
          </p>
          <div className="today-recorded-tags">
            {log.diet.map((id) => (
              <button
                type="button"
                className="recorded-tag"
                key={`diet-${id}`}
                aria-label={`删除标签 ${DIET_LABEL.get(id) ?? id}`}
                onClick={() => removeFrom('diet', id)}
              >
                {wordFor('diet', id, DIET_LABEL.get(id) ?? id)}
                <span aria-hidden="true">×</span>
              </button>
            ))}
            {log.mood.map((id) => (
              <button
                type="button"
                className="recorded-tag mood"
                key={`mood-${id}`}
                aria-label={`删除标签 ${MOOD_LABEL.get(id) ?? id}`}
                onClick={() => removeFrom('mood', id)}
              >
                {wordFor('mood', id, MOOD_LABEL.get(id) ?? id)}
                <span aria-hidden="true">×</span>
              </button>
            ))}
            {log.skincare.map((id) => (
              <button
                type="button"
                className="recorded-tag skincare"
                key={`skincare-${id}`}
                aria-label={`删除标签 ${SKINCARE_LABEL.get(id) ?? id}`}
                onClick={() => removeFrom('skincare', id)}
              >
                {wordFor('skincare', id, SKINCARE_LABEL.get(id) ?? id)}
                <span aria-hidden="true">×</span>
              </button>
            ))}
            {log.feel.map((id) => (
              <button
                type="button"
                className="recorded-tag feel"
                key={`feel-${id}`}
                aria-label={`删除标签 ${FEEL_LABEL.get(id) ?? id}`}
                onClick={() => removeFrom('feel', id)}
              >
                {wordFor('feel', id, FEEL_LABEL.get(id) ?? id)}
                <span aria-hidden="true">×</span>
              </button>
            ))}
            {log.sleepHours > 0 && (
              <button
                type="button"
                className="recorded-tag sleep"
                key="sleep"
                aria-label="删除睡眠记录"
                onClick={() => onChange({ sleepHours: 0 })}
              >
                睡 {log.sleepHours}h
                <span aria-hidden="true">×</span>
              </button>
            )}
            {log.exercise && (
              <button
                type="button"
                className="recorded-tag sleep"
                key="exercise"
                aria-label="删除运动记录"
                onClick={() => onChange({ exercise: false, exerciseMinutes: 0 })}
              >
                运动
                <span aria-hidden="true">×</span>
              </button>
            )}
          </div>
        </div>
      )}

      <div className="chat-log" aria-live="polite">
        {messages.map((message) =>
          message.role === 'user' ? (
            <div className="msg-row user" key={message.id}>
              <div className="bubble user">{message.text}</div>
              {userAvatar && <img className="avatar" src={userAvatar} alt="我" />}
            </div>
          ) : (
            <div className="msg-row assistant" key={message.id}>
              <img className="avatar" src="/xiaofu.png" alt="小肤" />
              <div className="bubble assistant">
                <p className="msg-text">{message.text}</p>
                {message.evidence && message.evidence.length > 0 && (
                  <p className="msg-evidence">
                    依据 · {message.evidence.map((item) => EVIDENCE_TEXT[item]).join(' + ')}
                  </p>
                )}
              </div>
            </div>
          ),
        )}
        {typing && (
          <div className="msg-row assistant">
            <img className="avatar" src="/xiaofu.png" alt="" aria-hidden="true" />
            <div className="bubble assistant typing" aria-label="小肤正在输入">
              <span />
              <span />
              <span />
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {notice && <p className="chat-notice">{notice}</p>}

      {connected ? (
        <div className="composer-dock">
          <div className="scenario-rail">
            {SCENARIOS.map((scenario) => (
              <button
                type="button"
                className="scenario-chip"
                key={scenario.id}
                disabled={typing}
                onClick={() => runScenario(scenario)}
              >
                {scenario.label}
              </button>
            ))}
          </div>
          <form className="composer" onSubmit={handleSubmit}>
            <input
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="说说今天吃了什么、睡得怎么样…"
              maxLength={200}
              aria-label="输入今天的情况"
            />
            <button type="submit" disabled={typing || !input.trim()} aria-label="发送">
              发送
            </button>
          </form>
        </div>
      ) : (
        <div className="scenario-dock">
          <p className="dock-title">选一个今天的场景</p>
          <div className="scenario-grid">
            {SCENARIOS.map((scenario) => (
              <button
                type="button"
                className="scenario-card"
                key={scenario.id}
                disabled={typing}
                onClick={() => runScenario(scenario)}
              >
                <span className="scenario-label">{scenario.label}</span>
                <span className="scenario-desc">{scenario.desc}</span>
              </button>
            ))}
          </div>
          <p className="dock-note">
            未配置 Key 时只能选上面 4 个场景；填写 Key 后可以自由输入，由模型生成回复。
          </p>
        </div>
      )}

      <AISettings
        open={settingsOpen}
        config={config}
        onClose={() => setSettingsOpen(false)}
        onSave={handleSaveConfig}
      />

      <QuickLog
        open={quickOpen}
        log={log}
        onClose={() => setQuickOpen(false)}
        onSave={(patch) => {
          onChange(patch)
          setQuickOpen(false)
        }}
      />
    </div>
  )
}
