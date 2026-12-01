import { useMemo, useState } from 'react'
import { formatCN, keyToDate, lastNDays, shortWeekday, todayKey } from '../lib/date'
import { loadDiagnosisHistory, loadLogs, loadMentions, removeDiagnosisForDate } from '../lib/storage'
import { buildAttribution } from '../lib/insight'
import { DIET_OPTIONS, MOOD_OPTIONS } from '../lib/labels'
import { compareScore, diffIssues, scoreDiagnosis, scoreLabel, TREND_TEXT } from '../lib/trend'

const W = 320
const H = 120
const PAD_X = 18
const PAD_Y = 16

// 三条客观指标各自的取值范围，用于把不同量纲放到同一张迷你曲线里。
const METRIC_DEFS = [
  { key: 'ita' as const, label: 'ITA° 肤色', unit: '°', min: -20, max: 70 },
  { key: 'redness' as const, label: '泛红 a*', unit: '', min: 5, max: 25 },
  { key: 'shine' as const, label: '油光', unit: '%', min: 0, max: 40 },
]

function sparkPath(values: (number | null)[], min: number, max: number): string {
  const step = values.length > 1 ? 100 / (values.length - 1) : 0
  const parts: string[] = []
  values.forEach((value, index) => {
    if (value === null) return
    const clamped = Math.max(min, Math.min(max, value))
    const x = index * step
    const y = 4 + (1 - (clamped - min) / (max - min)) * 24
    parts.push(`${parts.length === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
  })
  return parts.join(' ')
}

export function Trend({
  onGoCheck,
  onDeleteDay,
}: {
  onGoCheck: () => void
  onDeleteDay: (date: string) => void
}) {
  const [history, setHistory] = useState(() => loadDiagnosisHistory())
  const [logs, setLogs] = useState(() => loadLogs())
  const insight = useMemo(() => buildAttribution(history, logs), [history, logs])
  const days = lastNDays(7)
  const today = todayKey()

  const series = days.map((key) => {
    const diagnosis = history[key]
    return { key, diagnosis, score: diagnosis ? scoreDiagnosis(diagnosis) : null }
  })

  // 每天的得分和前一次有记录的得分对比，用于标出「↓6」这类变化。
  let previousScore: number | null = null
  const withDelta = series.map((item) => {
    const delta = item.score !== null && previousScore !== null ? item.score - previousScore : null
    if (item.score !== null) previousScore = item.score
    return { ...item, delta }
  })

  const dietLabel = new Map(DIET_OPTIONS.map((item) => [item.id, item.label]))
  const moodLabel = new Map(MOOD_OPTIONS.map((item) => [item.id, item.label]))
  const mentions = loadMentions()

  // 删除某天的测肤、饮食和睡眠记录，避免误测或测试数据一直留在曲线里。
  const handleDelete = (key: string) => {
    const label = key === today ? '今天' : formatCN(keyToDate(key))
    if (!window.confirm(`删除${label}的测肤、饮食和睡眠记录？删除后无法恢复。`)) return
    removeDiagnosisForDate(key)
    setHistory(loadDiagnosisHistory())
    setLogs((previous) => {
      if (!(key in previous)) return previous
      const next = { ...previous }
      delete next[key]
      return next
    })
    onDeleteDay(key)
  }

  const recorded = series.filter((item) => item.score !== null)

  // 客观指标取自每天诊断里本地算出的 metrics，老数据没有就显示为空。
  const metricSeries = METRIC_DEFS.map((def) => {
    const values = series.map((item) => {
      const metrics = item.diagnosis?.metrics
      return metrics ? metrics[def.key] : null
    })
    const latestValue = [...values].reverse().find((value): value is number => value !== null) ?? null
    return { ...def, values, latestValue }
  })
  const hasMetrics = metricSeries.some((item) => item.latestValue !== null)

  const points = series.map((item, index) => {
    const x = PAD_X + (index * (W - PAD_X * 2)) / (series.length - 1)
    const y =
      item.score === null ? null : PAD_Y + ((100 - item.score) / 100) * (H - PAD_Y * 2)
    return { ...item, x, y }
  })

  const pathParts = points
    .filter((point) => point.y !== null)
    .map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)},${(point.y as number).toFixed(1)}`)
  const path = pathParts.join(' ')

  if (recorded.length === 0) {
    return (
      <div className="page-inner">
        <header className="page-head">
          <div>
            <p className="eyebrow">最近 7 天</p>
            <h1>皮肤变化</h1>
          </div>
        </header>
        <div className="card trend-empty">
          <p>还没有测肤记录。</p>
          <p className="trend-empty-hint">
            每天拍一张正脸照片，小肤会分析这天的皮肤状态。坚持几天，这里就会画出你的皮肤变化曲线。
          </p>
          <button type="button" className="primary-btn" onClick={onGoCheck}>
            去测一张
          </button>
        </div>
      </div>
    )
  }

  const latest = recorded[recorded.length - 1]
  const previous = recorded.length >= 2 ? recorded[recorded.length - 2] : undefined
  const latestScore = latest.score as number
  const dir = previous ? compareScore(latestScore, previous.score as number) : 'same'
  const diff = latest.diagnosis ? diffIssues(previous?.diagnosis, latest.diagnosis) : { added: [], removed: [] }

  return (
    <div className="page-inner">
      <header className="page-head">
        <div>
          <p className="eyebrow">最近 7 天</p>
          <h1>皮肤变化</h1>
        </div>
      </header>

      <div className="card trend-hero">
        <div className="trend-score-row">
          <div>
            <p className="trend-score">{latestScore}</p>
            <p className="trend-score-label">{scoreLabel(latestScore)}</p>
          </div>
          <div className="trend-delta">
            {previous ? (
              <span className={`trend-badge ${dir}`}>
                {dir === 'better' ? '↑' : dir === 'worse' ? '↓' : '—'} {TREND_TEXT[dir]}
              </span>
            ) : (
              <span className="trend-badge same">首次记录</span>
            )}
            <p className="trend-meta">
              {latest.key === today ? '今天' : shortWeekday(latest.key)}测得 · 共记录 {recorded.length} 天
            </p>
          </div>
        </div>

        {(diff.added.length > 0 || diff.removed.length > 0) && (
          <div className="trend-diff">
            {diff.added.length > 0 && (
              <p className="trend-diff-line added">比上次多了：{diff.added.join('、')}</p>
            )}
            {diff.removed.length > 0 && (
              <p className="trend-diff-line removed">比上次少了：{diff.removed.join('、')}</p>
            )}
          </div>
        )}
      </div>

      <section className="section">
        <div className="section-head">
          <h2>哪些习惯在影响皮肤</h2>
          <span>每天记一记就能看出来</span>
        </div>
        {insight.items.length > 0 ? (
          <div className="card insight-list">
            {insight.items.map((item) => (
              <div className="insight-row" key={item.id}>
                <span className={`insight-tag ${item.avgDelta < 0 ? 'bad' : 'good'}`}>
                  {item.label}
                </span>
                <p className="insight-text">
                  {item.avgDelta < 0 ? '第二天平均低' : '第二天平均高'} {Math.abs(item.avgDelta)} 分
                </p>
                <span className="insight-meta">{item.samples} 次</span>
              </div>
            ))}
            <p className="insight-note">
              只统计「当天有记录、第二天也测了肤」的连续两天，记录越多越准，不构成医学结论。
            </p>
          </div>
        ) : (
          <div className="card">
            <p className="disclaimer">
              每天在「今天」页记一下吃喝作息，第二天再测个肤，这里就会直观显示是哪些习惯让你的皮肤变好或变差。
            </p>
          </div>
        )}
      </section>

      <section className="section">
        <div className="section-head">
          <h2>状态曲线</h2>
          <span>越高越好</span>
        </div>
        <div className="card">
          <svg viewBox={`0 0 ${W} ${H}`} className="trend-chart" role="img" aria-label="最近 7 天皮肤状态曲线">
            {[0.25, 0.5, 0.75].map((ratio) => (
              <line
                key={ratio}
                x1={PAD_X}
                x2={W - PAD_X}
                y1={PAD_Y + ratio * (H - PAD_Y * 2)}
                y2={PAD_Y + ratio * (H - PAD_Y * 2)}
                className="trend-grid"
              />
            ))}
            {path && <path d={path} className="trend-line" />}
            {points.map((point) =>
              point.y === null ? null : (
                <circle
                  key={point.key}
                  cx={point.x}
                  cy={point.y}
                  r={point.key === today ? 4.5 : 3.5}
                  className={`trend-dot${point.key === today ? ' today' : ''}`}
                />
              ),
            )}
          </svg>
          <div className="trend-axis">
            {days.map((key) => (
              <span key={key} className={key === today ? 'today' : ''}>
                {key === today ? '今' : shortWeekday(key)}
              </span>
            ))}
          </div>
        </div>
      </section>

      {hasMetrics && (
        <section className="section">
          <div className="section-head">
            <h2>客观指标</h2>
            <span>照片像素算出</span>
          </div>
          <div className="metric-grid">
            {metricSeries.map((item) => (
              <div className="metric-card" key={item.key}>
                <p className="metric-label">{item.label}</p>
                <p className="metric-value">
                  {item.latestValue === null ? '—' : `${item.latestValue}${item.unit}`}
                </p>
                <svg
                  viewBox="0 0 100 32"
                  className="metric-spark"
                  role="img"
                  aria-label={`${item.label}最近 7 天曲线`}
                  preserveAspectRatio="none"
                >
                  <path d={sparkPath(item.values, item.min, item.max)} className="metric-spark-line" />
                </svg>
              </div>
            ))}
          </div>
          <p className="metric-note">
            ITA° 越大肤色越白，a* 越大越泛红，油光占比越高越出油。数值受光线和角度影响，只看自己的变化趋势。
          </p>
        </section>
      )}

      <section className="section">
        <div className="section-head">
          <h2>每天的情况</h2>
          <span>饮食 · 睡眠 · 得分</span>
        </div>
        <div className="trend-days">
          {withDelta
            .slice()
            .reverse()
            .map((item) => {
              const log = logs[item.key]
              // 聊天里说过的词优先展示（「蛋糕」），自己勾选的用标准名（「清淡」）。
              const spoken = mentions[item.key] ?? []
              const wordOf = (field: string, id: string, fallback: string) =>
                spoken.find((entry) => entry.field === field && entry.id === id)?.word ?? fallback
              const diet = log
                ? log.diet.map((id) => wordOf('diet', id, dietLabel.get(id) ?? id))
                : []
              const mood = log
                ? (log.mood ?? []).map((id) => wordOf('mood', id, moodLabel.get(id) ?? id))
                : []
              const sleep = log && log.sleepHours > 0 ? log.sleepHours : null
              const hasMeta = diet.length > 0 || mood.length > 0 || sleep !== null
              return (
                <div
                  className={`trend-day-row${item.score === null ? ' empty' : ''}`}
                  key={item.key}
                >
                  <div className="trend-day-main">
                    <span className="trend-day-date">
                      {item.key === today ? '今天' : shortWeekday(item.key)}
                    </span>
                    {item.score === null ? (
                      <span className="trend-day-empty">未测</span>
                    ) : (
                      <span className="trend-day-issues">
                        {item.diagnosis && item.diagnosis.issues.length > 0
                          ? item.diagnosis.issues
                              .slice(0, 3)
                              .map((issue) => issue.name)
                              .join('、')
                          : '没看出明显问题'}
                      </span>
                    )}
                    {item.score !== null && (
                      <span className="trend-day-score">
                        {item.score}
                        {item.delta !== null && item.delta !== 0 && (
                          <span className={`trend-day-delta ${item.delta > 0 ? 'up' : 'down'}`}>
                            {item.delta > 0 ? `↑${item.delta}` : `↓${Math.abs(item.delta)}`}
                          </span>
                        )}
                      </span>
                    )}
                    {(item.score !== null || hasMeta) && (
                      <button
                        type="button"
                        className="trend-day-del"
                        aria-label={`删除${item.key}这一天的记录`}
                        onClick={() => handleDelete(item.key)}
                      >
                        删除
                      </button>
                    )}
                  </div>
                  {hasMeta && (
                    <div className="trend-day-meta">
                      {diet.map((label) => (
                        <span className="trend-day-chip" key={label}>
                          {label}
                        </span>
                      ))}
                      {mood.map((label) => (
                        <span className="trend-day-chip mood" key={label}>
                          {label}
                        </span>
                      ))}
                      {sleep !== null && (
                        <span className={`trend-day-chip${sleep < 6.5 ? ' warn' : ''}`}>
                          睡 {sleep}h
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
        </div>
        <p className="trend-days-note">
          每行是当天的饮食和睡眠；往下看下一天的得分变化，就能对上「昨天做了什么、今天皮肤怎么样」。
        </p>
      </section>

      <div className="trend-actions">
        <button type="button" className="primary-btn" onClick={onGoCheck}>
          {history[today] ? '今天再测一次' : '测今天的皮肤'}
        </button>
      </div>
    </div>
  )
}
