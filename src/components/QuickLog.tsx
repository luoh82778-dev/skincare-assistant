import { useEffect, useState } from 'react'
import type { DayLog } from '../types'
import { DIET_GROUPS, MOOD_OPTIONS } from '../lib/labels'

const SLEEP_PRESETS = [5, 6, 7, 8]

export function QuickLog({
  open,
  log,
  onClose,
  onSave,
}: {
  open: boolean
  log: DayLog
  onClose: () => void
  onSave: (patch: Partial<DayLog>) => void
}) {
  const [sleep, setSleep] = useState(7)
  const [diet, setDiet] = useState<string[]>([])
  const [mood, setMood] = useState<string[]>([])

  useEffect(() => {
    if (!open) return
    setSleep(log.sleepHours > 0 ? log.sleepHours : 7)
    setDiet(log.diet)
    setMood(log.mood ?? [])
  }, [open, log])

  if (!open) return null

  const toggleDiet = (id: string) => {
    setDiet((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))
  }

  const toggleMood = (id: string) => {
    setMood((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))
  }

  return (
    <div className="sheet-overlay" onClick={onClose} role="presentation">
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label="快速记录"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sheet-head">
          <h2>快速记一下</h2>
          <button type="button" className="sheet-close" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </div>
        <p className="sheet-desc">点两下就好，用来判断哪些习惯影响了第二天的皮肤。</p>

        <p className="quicklog-label">今天吃了什么</p>
        {DIET_GROUPS.map((group) => (
          <div key={group.title} className="diet-group">
            <p className="diet-group-title">{group.title}</p>
            <div className="chips">
              {group.items.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className={`chip${diet.includes(item.id) ? ' active' : ''}`}
                  onClick={() => toggleDiet(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        ))}

        <p className="quicklog-label">今天心情怎么样</p>
        <div className="chips">
          {MOOD_OPTIONS.map((item) => (
            <button
              type="button"
              key={item.id}
              className={`chip${mood.includes(item.id) ? ' active' : ''}`}
              onClick={() => toggleMood(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <p className="quicklog-label">睡了多久</p>
        <div className="chips">
          {SLEEP_PRESETS.map((hour) => (
            <button
              type="button"
              key={hour}
              className={`chip${sleep === hour ? ' active' : ''}`}
              onClick={() => setSleep(hour)}
            >
              {hour} 小时
            </button>
          ))}
        </div>
        <label className="field">
          <span>或者直接填（小时）</span>
          <input
            type="number"
            min="0"
            max="14"
            step="0.5"
            value={sleep || ''}
            onChange={(event) => setSleep(Number(event.target.value))}
            placeholder="7.5"
          />
        </label>

        <div className="sheet-actions">
          <button type="button" className="ghost-sm-btn" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="primary-sm-btn"
            onClick={() =>
              onSave({ sleepHours: Math.max(0, Math.min(14, sleep || 0)), diet, mood })
            }
          >
            保存
          </button>
        </div>
      </div>
    </div>
  )
}
