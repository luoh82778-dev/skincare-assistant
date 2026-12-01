import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { ChatMessage, DayLog, LLMConfig, SceneId, SkinProfile } from '../types'
import { composeReply, greetingMessage, mergeLog, parseMessage, parseMentions } from '../lib/chat'
import { askGreeting, askLLM, hasLLMConfig } from '../lib/llm'
import { AISettings } from '../components/AISettings'
import { HistoryDrawer } from '../components/ChatHistory'
import { QuickLog } from '../components/QuickLog'
import { SCENARIOS, type Scenario } from '../data/scenarios'
import { buildReminder, buildAttribution } from '../lib/insight'
import {
  addMentions,
  clearLLMConfig,
  hasAiGreeting,
  loadChat,
  loadDiagnosisHistory,
  loadLLMConfig,
  loadLogs,
  markAiGreeting,
  saveChat,
  saveLLMConfig,
} from '../lib/storage'
import { formatCN, keyToDate, weekdayCN } from '../lib/date'
import { scoreDiagnosis } from '../lib/trend'
import { FEEL_OPTIONS, MOOD_OPTIONS, SKIN_TYPE_LABEL } from '../lib/labels'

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
    const greeting = greetingMessage(profile, hasLLMConfig(loadLLMConfig()))
    const stored = loadChat()[log.date]
    if (stored && stored.length > 0) {
      // 只存了旧版问候语时换成新版三段式问候；已经聊过就保留原记录。
      const onlyOldGreeting =
        stored.length === 1 && stored[0].role === 'assistant' && stored[0].id === 'greeting'
      return onlyOldGreeting ? [greeting] : stored
    }
    return [greeting]
  })
  const [typing, setTyping] = useState(false)
  const [config, setConfig] = useState<LLMConfig | null>(() => loadLLMConfig())
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [input, setInput] = useState('')
  const [quickOpen, setQuickOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const chat = loadChat()
    chat[log.date] = messages
    saveChat(chat)
  }, [messages, log.date])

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
          message.id === 'greeting-v2' ? { ...message, text } : message,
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

  // 把最近的测肤结果和习惯归因整理成一段话，让模型能用「你自己的数据」说话。
  const buildHistoryBrief = (): string => {
    const history = loadDiagnosisHistory()
    const logs = loadLogs()
    const attribution = buildAttribution(history, logs)
    const parts: string[] = []

    if (attribution.items.length > 0) {
      parts.push(
        '习惯与次日变化：' +
          attribution.items
            .map(
              (item) =>
                `${item.label}出现 ${item.samples} 次、次日平均${item.avgDelta > 0 ? '高' : '低'} ${Math.abs(item.avgDelta)} 分`,
            )
            .join('；'),
      )
    }

    const keys = Object.keys(history).sort().slice(-3)
    if (keys.length > 0) {
      parts.push(
        '最近测肤：' +
          keys.map((key) => `${formatCN(keyToDate(key))} ${scoreDiagnosis(history[key])} 分`).join('，'),
      )
    }

    if (attribution.recordedDays > 0) {
      parts.push(`近 14 天有 ${attribution.recordedDays} 天有记录`)
    }

    return parts.join('。')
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

    // 顺手记下用户的原话词（如「蛋糕」），趋势页会优先显示这些词。
    const found = parseMentions(text)
    if (found.length > 0) addMentions(log.date, found)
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
          historyBrief: buildHistoryBrief(),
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

  // 点问候卡里的标签直接记进当天，再点一次取消。
  const toggleTag = (field: 'feel' | 'mood', id: string) => {
    const current = field === 'feel' ? log.feel ?? [] : log.mood ?? []
    const next = current.includes(id)
      ? current.filter((item) => item !== id)
      : [...current, id]
    onChange(field === 'feel' ? { feel: next } : { mood: next })
  }
  // 今天还没开口时，在问候下面给出可点的皮肤/心情标签。
  const showGreetQuick = !typing && !messages.some((message) => message.role === 'user')

  return (
    <div className="chat-screen">
      <header className="chat-head">
        <button
          type="button"
          className="icon-btn"
          aria-label="历史对话"
          onClick={() => setHistoryOpen(true)}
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
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
        <div className="chat-title">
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
                  <p className="msg-evidence">通用建议，不替代就医</p>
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
        {showGreetQuick && (
          <div className="greet-quick">
            <p className="greet-quick-title">点一下，直接记到今天</p>
            <div className="greet-quick-group">
              <span className="greet-quick-label">皮肤感受</span>
              <div className="greet-quick-chips">
                {FEEL_OPTIONS.map((option) => {
                  const active = (log.feel ?? []).includes(option.id)
                  return (
                    <button
                      type="button"
                      key={option.id}
                      className={`greet-chip${active ? ' active' : ''}`}
                      aria-pressed={active}
                      onClick={() => toggleTag('feel', option.id)}
                    >
                      {option.label}
                    </button>
                  )
                })}
              </div>
            </div>
            <div className="greet-quick-group">
              <span className="greet-quick-label">心情</span>
              <div className="greet-quick-chips">
                {MOOD_OPTIONS.map((option) => {
                  const active = (log.mood ?? []).includes(option.id)
                  return (
                    <button
                      type="button"
                      key={option.id}
                      className={`greet-chip${active ? ' active' : ''}`}
                      aria-pressed={active}
                      onClick={() => toggleTag('mood', option.id)}
                    >
                      {option.label}
                    </button>
                  )
                })}
              </div>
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

      <HistoryDrawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        onChanged={() => {
          const stored = loadChat()[log.date]
          setMessages(
            stored && stored.length > 0
              ? stored
              : [greetingMessage(profile, hasLLMConfig(config))],
          )
        }}
      />
    </div>
  )
}
