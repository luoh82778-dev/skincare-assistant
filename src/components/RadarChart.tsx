import type { SkinScores } from '../types'
import { SCORE_ROWS } from '../lib/labels'

const RADAR_LABELS: Record<keyof SkinScores, string> = {
  oil: '出油',
  hydration: '水润',
  sensitivity: '敏感',
  acne: '痘痘',
  dullness: '暗沉',
  tolerance: '耐受',
}

const CX = 155
const CY = 118
const R = 80
const LABEL_R = 104

export function RadarChart({ scores }: { scores: SkinScores }) {
  const angle = (index: number) => ((-90 + index * 60) * Math.PI) / 180

  const point = (index: number, ratio: number): [number, number] => {
    const a = angle(index)
    return [CX + Math.cos(a) * R * ratio, CY + Math.sin(a) * R * ratio]
  }

  const polygon = (ratio: number) =>
    SCORE_ROWS.map((_, index) => point(index, ratio).join(',')).join(' ')

  const valuePolygon = SCORE_ROWS.map((row, index) =>
    point(index, scores[row.key] / 100).join(','),
  ).join(' ')

  return (
    <svg className="radar" viewBox="0 0 310 236" role="img" aria-label="六项皮肤特点雷达图">
      <polygon points={polygon(1)} className="radar-surface" />
      {[0.25, 0.5, 0.75, 1].map((ratio) => (
        <polygon key={ratio} points={polygon(ratio)} className="radar-grid" />
      ))}
      {SCORE_ROWS.map((_, index) => {
        const [x, y] = point(index, 1)
        return <line key={index} x1={CX} y1={CY} x2={x} y2={y} className="radar-grid" />
      })}
      <polygon points={valuePolygon} className="radar-value" />
      {SCORE_ROWS.map((row, index) => {
        const [x, y] = point(index, scores[row.key] / 100)
        return <circle key={row.key} cx={x} cy={y} r="4.2" className="radar-dot" />
      })}
      {SCORE_ROWS.map((row, index) => {
        const a = angle(index)
        const cos = Math.cos(a)
        const x = CX + cos * LABEL_R
        const y = CY + Math.sin(a) * LABEL_R
        const anchor = Math.abs(cos) < 0.25 ? 'middle' : cos > 0 ? 'start' : 'end'
        return (
          <text
            key={row.key}
            x={x}
            y={y}
            textAnchor={anchor}
            dominantBaseline="middle"
            className="radar-label"
          >
            {RADAR_LABELS[row.key]}
          </text>
        )
      })}
    </svg>
  )
}
