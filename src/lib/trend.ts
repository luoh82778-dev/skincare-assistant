import type { SkinDiagnosis } from '../types'

// 每个问题按严重程度扣分，越重扣得越多；分数完全由识别到的问题算出，模型不直接给分。
// 这样干净皮肤（没问题）能拿到 90 以上，问题多或重才会掉到 60 以下。
const SEVERITY_WEIGHT: Record<string, number> = { 轻: 6, 中: 14, 重: 26 }

export type TrendDir = 'better' | 'worse' | 'same'

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)))
}

// 非自然光（室内灯、暖光、偏暗、强光）会让 ITA°、泛红整体偏移，
// 这种条件下的绝对分只能当趋势参考，最高按 85 计，避免给出虚高的分数。
export function isReferenceShooting(diagnosis: SkinDiagnosis): boolean {
  const lighting = diagnosis.shooting?.lighting
  return Boolean(lighting && lighting !== 'natural' && lighting !== 'unknown')
}

export function scoreDiagnosis(diagnosis: SkinDiagnosis): number {
  const penalty = diagnosis.issues.reduce(
    (sum, issue) => sum + (SEVERITY_WEIGHT[issue.severity] ?? 10),
    0,
  )
  // 问题数量多说明整体状况更复杂，每个额外问题再扣 2 分。
  const spread = Math.max(0, diagnosis.issues.length - 1) * 2
  const score = clampScore(100 - penalty - spread)
  return isReferenceShooting(diagnosis) ? Math.min(score, 85) : score
}

export function compareScore(current: number, previous: number): TrendDir {
  if (current - previous >= 4) return 'better'
  if (previous - current >= 4) return 'worse'
  return 'same'
}

export function scoreLabel(score: number): string {
  if (score >= 85) return '状态稳定'
  if (score >= 70) return '还不错'
  if (score >= 60) return '一般，还能提升'
  return '需要重点护理'
}

export const TREND_TEXT: Record<TrendDir, string> = {
  better: '比上次好一些',
  worse: '比上次差一点',
  same: '和上次差不多',
}

// 对比两次诊断的问题变化，回答「是长痘了还是变好了」。
export function diffIssues(
  previous: SkinDiagnosis | undefined,
  current: SkinDiagnosis,
): { added: string[]; removed: string[] } {
  if (!previous) return { added: [], removed: [] }
  const prevNames = new Set(previous.issues.map((issue) => issue.name))
  const currNames = new Set(current.issues.map((issue) => issue.name))
  const added = current.issues
    .filter((issue) => !prevNames.has(issue.name))
    .map((issue) => issue.name)
  const removed = previous.issues
    .filter((issue) => !currNames.has(issue.name))
    .map((issue) => issue.name)
  return { added, removed }
}
