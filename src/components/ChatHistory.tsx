import { useMemo, useState } from 'react'
import type { ChatMessage } from '../types'
import { loadChat, saveChat } from '../lib/storage'
import { formatCN, keyToDate, todayKey } from '../lib/date'

interface QaPair {
  id: string
  date: string
  index: number
  question: ChatMessage
  answer?: ChatMessage
}

// 历史对话抽屉：把每天的问答拆成一条条记录平铺展示，每条都能单独删除。
export function HistoryDrawer({
  open,
  onClose,
  onChanged,
}: {
  open: boolean
  onClose: () => void
  onChanged?: () => void
}) {
  const [expanded, setExpanded] = useState<string | null>(null)
  const [version, setVersion] = useState(0)

  const pairs = useMemo(() => {
    if (!open) return [] as QaPair[]
    const chat = loadChat()
    const list: QaPair[] = []
    for (const [date, messages] of Object.entries(chat)) {
      messages.forEach((message, index) => {
        if (message.role !== 'user') return
        const next = messages[index + 1]
        list.push({
          id: `${date}-${message.id}`,
          date,
          index,
          question: message,
          answer: next && next.role === 'assistant' ? next : undefined,
        })
      })
    }
    // 日期倒序；同一天里最新的问答排前面。
    list.sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1
      return b.index - a.index
    })
    return list
    // version 用于删除后强制重新读取本地存储。
  }, [open, version])

  if (!open) return null
  const today = todayKey()
  const dayLabel = (key: string) => (key === today ? '今天' : formatCN(keyToDate(key)))

  const removePair = (pair: QaPair) => {
    if (!window.confirm('删除这条对话？删除后无法恢复。')) return
    const chat = loadChat()
    const list = (chat[pair.date] ?? []).filter(
      (message) => message.id !== pair.question.id && message.id !== pair.answer?.id,
    )
    if (list.some((message) => message.role === 'user')) chat[pair.date] = list
    else delete chat[pair.date]
    saveChat(chat)
    setVersion((value) => value + 1)
    onChanged?.()
  }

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
          <h2>历史对话</h2>
          <button type="button" className="sheet-close" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </div>

        <div className="history-list">
          {pairs.length === 0 && (
            <p className="history-empty">还没有聊天记录，先跟小肤说句话吧。</p>
          )}
          {pairs.map((pair) => {
            const isOpen = expanded === pair.id
            return (
              <div className={`history-item${isOpen ? ' open' : ''}`} key={pair.id}>
                <div className="history-item-row">
                  <button
                    type="button"
                    className="history-item-main"
                    onClick={() => setExpanded(isOpen ? null : pair.id)}
                  >
                    <span className="history-item-date">{dayLabel(pair.date)}</span>
                    <span className="history-item-text">{pair.question.text}</span>
                  </button>
                  <button
                    type="button"
                    className="history-item-del"
                    aria-label="删除这条对话"
                    onClick={() => removePair(pair)}
                  >
                    删除
                  </button>
                </div>
                {isOpen && (
                  <div className="history-item-body">
                    <p className="history-msg user">{pair.question.text}</p>
                    {pair.answer ? (
                      <>
                        <p className="history-msg assistant">{pair.answer.text}</p>
                        {pair.answer.evidence && pair.answer.evidence.length > 0 && (
                          <p className="history-evidence">
                            依据 · {pair.answer.evidence.join(' + ')}
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="history-msg assistant">（这条还没有回复）</p>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </aside>
    </div>
  )
}
