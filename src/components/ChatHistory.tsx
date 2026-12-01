import { useMemo } from 'react'
import type { ChatMessage } from '../types'
import { loadChat } from '../lib/storage'
import { formatCN, keyToDate, todayKey } from '../lib/date'

// 历史问答：把每天和小肤的对话按日期留档，方便回看当时问过什么、给过什么建议。
export function ChatHistory({ open, onClose }: { open: boolean; onClose: () => void }) {
  const days = useMemo(() => {
    if (!open) return [] as { key: string; messages: ChatMessage[] }[]
    const chat = loadChat()
    return Object.entries(chat)
      .map(([key, messages]) => ({ key, messages: messages ?? [] }))
      .filter((day) => day.messages.some((message) => message.role === 'user'))
      .sort((a, b) => (a.key < b.key ? 1 : -1))
  }, [open])

  if (!open) return null
  const today = todayKey()

  return (
    <div className="sheet-overlay" onClick={onClose} role="presentation">
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label="历史问答"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sheet-head">
          <h2>历史问答</h2>
          <button type="button" className="sheet-close" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </div>
        <p className="sheet-desc">
          你和小肤聊过的内容都留在这里，换设备登录同一账号也能看到。
        </p>

        {days.length === 0 ? (
          <p className="history-empty">还没有问答记录，去「今天」和小肤聊聊吧。</p>
        ) : (
          <div className="history-list">
            {days.map((day) => (
              <details className="history-day" key={day.key} open={day.key === today}>
                <summary>
                  <span className="history-date">
                    {day.key === today ? '今天' : formatCN(keyToDate(day.key))}
                  </span>
                  <span className="history-count">
                    {day.messages.filter((message) => message.role === 'user').length} 个问题
                  </span>
                </summary>
                <div className="history-msgs">
                  {day.messages
                    .filter((message) => message.id !== 'greeting')
                    .map((message) => (
                      <div className={`history-msg ${message.role}`} key={message.id}>
                        <span className="history-role">
                          {message.role === 'user' ? '我' : '小肤'}
                        </span>
                        <p>{message.text}</p>
                      </div>
                    ))}
                </div>
              </details>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
