import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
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
  getCurrentUser,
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
import { MOOD_OPTIONS, SKIN_TYPE_LABEL } from '../lib/labels'
import { compressImage } from '../lib/vision'
import { isSpeechSupported, startSpeech, type SpeechController } from '../lib/speech'
import { startRecording, type RecordingSession } from '../lib/recorder'
import { hasSTTConfig, sttErrorText, transcribeAudio } from '../lib/stt'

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
  const userName = getCurrentUser()
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    const greeting = greetingMessage(profile, hasLLMConfig(loadLLMConfig()), userName)
    const stored = loadChat()[log.date]
    if (stored && stored.length > 0) {
      // 只存了旧版问候语时换成新版三段式问候；已经聊过就保留原记录。
      const onlyOldGreeting =
        stored.length === 1 &&
        stored[0].role === 'assistant' &&
        stored[0].id.startsWith('greeting')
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
  const [pendingImage, setPendingImage] = useState<string | null>(null)
  const [imageBusy, setImageBusy] = useState(false)
  const [listening, setListening] = useState(false)
  const [transcribing, setTranscribing] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const speechRef = useRef<SpeechController | null>(null)
  const recorderRef = useRef<RecordingSession | null>(null)
  const voiceBaseRef = useRef('')

  // 离开页面时停掉语音识别 / 录音，避免麦克风一直被占用。
  useEffect(() => {
    return () => {
      speechRef.current?.stop()
      recorderRef.current?.stop().catch(() => undefined)
    }
  }, [])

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
      const text = await askGreeting({ profile, config, name: userName })
      if (!text) return
      markAiGreeting(log.date)
      setMessages((previous) =>
        previous.map((message) =>
          message.id === 'greeting-v3' ? { ...message, text } : message,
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

  const send = (raw: string, scene?: SceneId, attachImage = true) => {
    const text = raw.trim()
    const image = attachImage ? pendingImage : null
    if ((!text && !image) || typing) return

    setNotice(null)
    if (listening) speechRef.current?.stop()
    if (recorderRef.current) {
      const recorder = recorderRef.current
      recorderRef.current = null
      setListening(false)
      recorder.stop().catch(() => undefined)
    }
    if (image) setPendingImage(null)
    setMessages((previous) => [
      ...previous,
      {
        id: makeId(),
        role: 'user',
        text: text || '看看这张照片',
        image: image ?? undefined,
      },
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
          userText: text || '帮我看看这张照片',
          image,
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
    send(scenario.userText, scenario.id, false)
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    send(input)
    setInput('')
  }

  // 选照片后先在本地压到 768px，再随消息发给模型；原图不上传。
  const handlePickImage = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !file.type.startsWith('image/')) return
    setNotice(null)
    setImageBusy(true)
    try {
      setPendingImage(await compressImage(file, 768, 0.7))
    } catch {
      setNotice('照片读取失败，换一张试试')
    } finally {
      setImageBusy(false)
    }
  }

  // 点麦克风开始/停止语音输入：
  // 配了语音转写服务就录音上传（所有浏览器可用）；否则用浏览器自带识别（免 Key）。
  const toggleVoice = () => {
    if (transcribing) return

    if (listening) {
      if (speechRef.current) {
        speechRef.current.stop()
        return
      }
      const recorder = recorderRef.current
      if (!recorder) return
      recorderRef.current = null
      setListening(false)
      setTranscribing(true)
      const stt = config?.stt
      void (async () => {
        try {
          const audio = await recorder.stop()
          if (!stt || !hasSTTConfig(stt)) {
            setNotice('语音转写配置不完整，请到 AI 设置里检查')
            return
          }
          const result = await transcribeAudio(audio, stt)
          if (result.ok) {
            setInput((voiceBaseRef.current + result.text).slice(0, 200))
          } else {
            setNotice(sttErrorText(result.error))
          }
        } catch {
          setNotice('录音处理失败，请重试')
        } finally {
          setTranscribing(false)
        }
      })()
      return
    }

    const stt = config?.stt
    if (hasSTTConfig(stt)) {
      setNotice(null)
      voiceBaseRef.current = input.trim() ? `${input.trim()} ` : ''
      void (async () => {
        try {
          recorderRef.current = await startRecording()
          setListening(true)
        } catch (error) {
          const code = error instanceof Error ? error.message : ''
          if (code === 'insecure') {
            setNotice('录音需要 https 或 localhost 打开，当前地址不支持麦克风')
          } else if (code === 'not-allowed') {
            setNotice('没有麦克风权限，请在浏览器里允许后重试')
          } else if (code === 'no-device') {
            setNotice('没有找到可用的麦克风')
          } else {
            setNotice('录音启动失败，请重试')
          }
        }
      })()
      return
    }

    if (!isSpeechSupported()) {
      setNotice(
        '当前浏览器不支持语音识别。可在 AI 设置里填语音转写接口（如 OpenAI whisper-1 / 硅基流动），或在 Chrome、Edge 里用 localhost/HTTPS 打开',
      )
      return
    }
    setNotice(null)
    voiceBaseRef.current = input.trim() ? `${input.trim()} ` : ''
    const controller = startSpeech({
      onText: (text) => {
        setInput((voiceBaseRef.current + text).slice(0, 200))
      },
      onError: (message) => {
        setNotice(message)
        setListening(false)
        speechRef.current = null
      },
      onEnd: () => {
        setListening(false)
        speechRef.current = null
      },
    })
    if (!controller) return
    speechRef.current = controller
    setListening(true)
  }

  const connected = hasLLMConfig(config)
  // 主动提醒由本地规则算出，没有配置 API Key 也照常显示。
  const reminder = useMemo(() => buildReminder(loadDiagnosisHistory()), [log.date])

  // 点心情标签直接记进当天，再点一次取消。
  const toggleMood = (id: string) => {
    const current = log.mood ?? []
    const next = current.includes(id)
      ? current.filter((item) => item !== id)
      : [...current, id]
    onChange({ mood: next })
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
              <div className="bubble user">
                {message.image && (
                  <img className="msg-img" src={message.image} alt="我发的照片" />
                )}
                {message.text && <p className="msg-text">{message.text}</p>}
              </div>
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
            <p className="greet-quick-title">点一下，把心情记到今天</p>
            <div className="greet-quick-chips">
              {MOOD_OPTIONS.map((option) => {
                const active = (log.mood ?? []).includes(option.id)
                return (
                  <button
                    type="button"
                    key={option.id}
                    className={`greet-chip${active ? ' active' : ''}`}
                    aria-pressed={active}
                    onClick={() => toggleMood(option.id)}
                  >
                    {option.label}
                  </button>
                )
              })}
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
          {pendingImage && (
            <div className="composer-attach">
              <img src={pendingImage} alt="待发送照片" />
              <span>照片会随这条消息发给小肤</span>
              <button
                type="button"
                className="attach-remove"
                onClick={() => setPendingImage(null)}
                aria-label="移除照片"
              >
                ×
              </button>
            </div>
          )}
          <form className="composer" onSubmit={handleSubmit}>
            <button
              type="button"
              className="composer-icon"
              onClick={() => fileRef.current?.click()}
              disabled={typing || imageBusy}
              aria-label="发送照片"
            >
              <svg
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="4" width="18" height="16" rx="3" />
                <circle cx="9" cy="10" r="1.6" />
                <path d="M4 17l4.5-4.5 3.5 3.5 3-3L20 17" />
              </svg>
            </button>
            <input
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder={
                transcribing
                  ? '正在转写…'
                  : listening
                    ? recorderRef.current
                      ? '正在录音，点一下结束…'
                      : '正在听你说…'
                    : '说说今天吃了什么、睡得怎么样…'
              }
              maxLength={200}
              aria-label="输入今天的情况"
            />
            <button
              type="button"
              className={`composer-icon${listening || transcribing ? ' listening' : ''}`}
              onClick={toggleVoice}
              disabled={typing || transcribing}
              aria-label={listening ? '停止语音输入' : transcribing ? '正在转写' : '语音输入'}
            >
              {listening || transcribing ? (
                <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
                  <rect x="7" y="7" width="10" height="10" rx="2" />
                </svg>
              ) : (
                <svg
                  viewBox="0 0 24 24"
                  width="20"
                  height="20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="9" y="3" width="6" height="11" rx="3" />
                  <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
                </svg>
              )}
            </button>
            <button
              type="submit"
              disabled={typing || (!input.trim() && !pendingImage)}
              aria-label="发送"
            >
              发送
            </button>
          </form>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={handlePickImage}
          />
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
              : [greetingMessage(profile, hasLLMConfig(config), userName)],
          )
        }}
      />
    </div>
  )
}
