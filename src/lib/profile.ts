import type { Concern, Sensitivity, SkinProfile, SkinScores, SkinType } from '../types'
import type { QuizOption } from '../data/questions'

const BASE: SkinScores = {
  oil: 40,
  hydration: 55,
  sensitivity: 28,
  acne: 24,
  dullness: 30,
  tolerance: 66,
}

function clamp(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)))
}

// 把六项参数折算成 0–100 的健康度再取平均，作为档案页的皮肤总得分。
// 出油只要不超过 45 就不扣分，避免干皮因为不油反而被算成状态差。
export function overallScore(scores: SkinScores): number {
  const oilHealth = 100 - Math.max(0, scores.oil - 45) * 1.2
  const average =
    (oilHealth +
      scores.hydration +
      (100 - scores.sensitivity) +
      (100 - scores.acne) +
      (100 - scores.dullness) +
      scores.tolerance) /
    6
  return clamp(average)
}

export function overallLabel(score: number): string {
  if (score >= 85) return '状态很好'
  if (score >= 70) return '还不错'
  if (score >= 55) return '一般，还能提升'
  return '需要重点护理'
}

export function buildProfile(selected: QuizOption[]): SkinProfile {
  const scores: SkinScores = { ...BASE }
  const zones = { tZoneOil: 45, cheekOil: 35 }

  for (const option of selected) {
    for (const key of Object.keys(option.delta) as (keyof SkinScores)[]) {
      scores[key] += option.delta[key] ?? 0
    }
    zones.tZoneOil += option.zones?.tZoneOil ?? 0
    zones.cheekOil += option.zones?.cheekOil ?? 0
  }

  for (const key of Object.keys(scores) as (keyof SkinScores)[]) {
    scores[key] = clamp(scores[key])
  }

  const tZoneOil = clamp(zones.tZoneOil)
  const cheekOil = clamp(zones.cheekOil)
  let skinType: SkinType

  // 敏感反应明显时先归为敏感肌，其余类型再按 T 区和两颊的差异判断。
  if (scores.sensitivity >= 58) skinType = 'sensitive'
  else if (tZoneOil >= 62 && cheekOil >= 55) skinType = 'oily'
  else if (tZoneOil >= 54 && cheekOil <= 48) {
    skinType = scores.hydration <= 48 ? 'combo-dry' : 'combo-oily'
  } else if (scores.oil <= 38 && scores.hydration <= 50) skinType = 'dry'
  else if (scores.hydration <= 42 && cheekOil <= 40) skinType = 'dry'
  else if (scores.oil >= 62 && tZoneOil >= 55) skinType = 'combo-oily'
  else skinType = 'normal'

  // 让类型与图形一致：全脸油皮和混油皮的出油特点应清晰可见。
  if (skinType === 'oily') scores.oil = Math.max(scores.oil, 80)
  if (skinType === 'combo-oily') scores.oil = Math.max(scores.oil, 65)
  if (skinType === 'dry') scores.oil = Math.min(scores.oil, 30)
  if (skinType === 'sensitive') scores.sensitivity = Math.max(scores.sensitivity, 60)

  let sensitivity: Sensitivity = 'low'
  if (scores.sensitivity >= 65) sensitivity = 'high'
  else if (scores.sensitivity >= 45) sensitivity = 'mid'

  const primaryConcern = selected.find((option) => option.concern)?.concern
  const concerns: Concern[] = []
  if (primaryConcern) concerns.push(primaryConcern)
  if (scores.acne >= 58 && !concerns.includes('acne')) concerns.push('acne')
  if (scores.dullness >= 58 && !concerns.includes('dullness')) concerns.push('dullness')
  if (scores.sensitivity >= 60 && !concerns.includes('redness')) concerns.push('redness')
  if (scores.hydration <= 42 && !concerns.includes('dryness')) concerns.push('dryness')

  return {
    skinType,
    sensitivity,
    concerns: concerns.slice(0, 3),
    scores,
    createdAt: new Date().toISOString(),
  }
}
