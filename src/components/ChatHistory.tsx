import { useMemo, useState } from 'react'
import type { ChatMessage } from '../types'
import { loadChat } from '../lib/storage'
import { formatCN, keyToDate, todayKey } from '../lib/date'

// 历史对话抽屉：从左侧滑出，按日期列出每天和小肤的聊天，点进去查看完整内容。
export function HistoryDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [selected, setSelected] = useState<string | null>(null)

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
  const current = days.find((day) => day.key === selected) ?? null

  const dayLabel = (key: string) => (key === today ? '今天' : formatCN(keyToDate(key)))

  return (
    <div className="history-overlay" onClick={onClose} role="presentation">
      <aside
        className="history-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="历史对话"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="history-drawer-head">
          {current ? (
            <button type="button" className="history-back" onClick={() => setSelected(null)}>
              ← 返回
            </button>
          ) : (
            <h2>历史对话</h2>
          )}
          <button type="button" className="sheet-close" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </div>

        {current ? (
          <div className="history-detail">
            <p className="history-detail-date">{dayLabel(current.key)}</p>
            <div className="history-msgs">
              {current.messages
                .filter((message) => message.id !== 'greeting')
                .map((message) => (
                  <div className={`history-msg ${message.role}`} key={message.id}>
                    <span className="history-role">{message.role === 'user' ? '我' : '小肤'}</span>
                    <p>{message.text}</p>
                  </div>
                ))}
            </div>
          </div>
        ) : (
          <div className="history-list">
            {days.length === 0 && (
              <p className="history-empty">还没有聊天记录，先跟小肤说句话吧。</p>
            )}
            {days.map((day) => {
              const list = day.messages.filter((message) => message.id !== 'greeting')
              const firstUser = list.find((message) => message.role === 'user')
              return (
                <button
                  type="button"
                  className="history-item"
                  key={day.key}
                  onClick={() => setSelected(day.key)}
                >
                  <span className="history-item-date">{dayLabel(day.key)}</span>
                  <span className="history-item-text">{firstUser?.text ?? '（无内容）'}</span>
                </button>
              )
            })}
          </div>
        )}
      </aside>
    </div>
  )
}
