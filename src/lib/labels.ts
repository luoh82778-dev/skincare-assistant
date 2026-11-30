import type { AdviceKind, Concern, Sensitivity, SkinScores, SkinType } from '../types'

export const SKIN_TYPE_LABEL: Record<SkinType, string> = {
  dry: '干皮',
  oily: '油皮',
  'combo-oily': '混油皮',
  'combo-dry': '混干皮',
  normal: '中性皮',
  sensitive: '敏感肌',
}

export const SKIN_TYPE_DESC: Record<SkinType, string> = {
  dry: '全脸容易紧绷、干燥或起皮，重点是温和清洁和补足保湿。',
  oily: '全脸容易泛油光，T 区通常更明显；控油的同时也别忘了补水。',
  'combo-oily': 'T 区油光明显，两颊相对中性或略油，适合分区控油和轻保湿。',
  'combo-dry': 'T 区有油光，两颊却容易紧绷或起皮，清洁和保湿都要分区照顾。',
  normal: '水油相对平衡，紧绷和油光都不明显，维持稳定比叠加功效更重要。',
  sensitive: '皮肤容易泛红、刺痛或受刺激，先减少刺激、修护屏障，再尝试功效产品。',
}

export const SENSITIVITY_LABEL: Record<Sensitivity, string> = {
  low: '耐受型',
  mid: '轻度敏感',
  high: '敏感肌',
}

export const CONCERN_LABEL: Record<Concern, string> = {
  acne: '痘痘闭口',
  redness: '泛红敏感',
  dullness: '暗沉',
  dryness: '干燥缺水',
  aging: '初老',
}

export interface ScoreRow {
  key: keyof SkinScores
  label: string
  hint: string
  levels: [string, string, string]
}

export const SCORE_ROWS: ScoreRow[] = [
  {
    key: 'oil',
    label: '出油程度',
    hint: '看全脸油光，尤其是额头和鼻子',
    levels: ['较少出油', '偶有油光', '油光明显'],
  },
  {
    key: 'hydration',
    label: '水润程度',
    hint: '分数低时更容易紧绷、起皮',
    levels: ['容易干燥', '偶尔紧绷', '水润稳定'],
  },
  {
    key: 'sensitivity',
    label: '泛红刺痛',
    hint: '分数高时更要减少刺激、先修护',
    levels: ['相对稳定', '偶尔泛红', '容易刺痛'],
  },
  {
    key: 'acne',
    label: '长痘闭口',
    hint: '反映长痘和闭口的倾向，不是医学诊断',
    levels: ['较少长痘', '偶尔冒痘', '痘闭口较多'],
  },
  {
    key: 'dullness',
    label: '暗沉程度',
    hint: '结合肤色、痘印和近期作息估算',
    levels: ['肤色较透亮', '略有暗沉', '暗沉较明显'],
  },
  {
    key: 'tolerance',
    label: '耐受能力',
    hint: '分数低时，尝试新功效产品要更谨慎',
    levels: ['耐受偏弱', '耐受一般', '耐受较好'],
  },
]

export function getScoreLevel(row: ScoreRow, value: number): string {
  if (value >= 67) return row.levels[2]
  if (value >= 34) return row.levels[1]
  return row.levels[0]
}

export const KIND_LABEL: Record<AdviceKind, string> = {
  care: '可以做',
  avoid: '先避开',
  remind: '提个醒',
}

// 饮食按口味 / 健康度分组，勾选时更有逻辑。
export const DIET_GROUPS = [
  {
    title: '清淡养肤',
    items: [
      { id: 'light', label: '清淡' },
      { id: 'veggie', label: '蔬菜' },
      { id: 'fruit', label: '水果' },
    ],
  },
  {
    title: '平常 / 甜口',
    items: [
      { id: 'dairy', label: '奶制品' },
      { id: 'sweet', label: '甜食' },
      { id: 'milktea', label: '奶茶' },
    ],
  },
  {
    title: '重口刺激',
    items: [
      { id: 'hotpot', label: '火锅' },
      { id: 'bbq', label: '烧烤' },
      { id: 'spicy', label: '辛辣' },
      { id: 'fried', label: '油炸' },
      { id: 'alcohol', label: '酒' },
    ],
  },
]

// 平铺版：供各处做 id → label 映射（趋势、文案生成等）。
export const DIET_OPTIONS = DIET_GROUPS.flatMap((group) => group.items)

export const MOOD_OPTIONS = [
  { id: 'happy', label: '心情不错' },
  { id: 'calm', label: '挺平静' },
  { id: 'low', label: '心情低落' },
  { id: 'stressed', label: '压力大' },
  { id: 'anxious', label: '焦虑' },
  { id: 'irritable', label: '烦躁' },
]

export const FEEL_OPTIONS = [
  { id: 'oily', label: '出油' },
  { id: 'tight', label: '紧绷' },
  { id: 'red', label: '泛红' },
  { id: 'breakout', label: '爆痘' },
  { id: 'dull', label: '暗沉' },
  { id: 'stable', label: '状态稳定' },
]

export const SKINCARE_OPTIONS = [
  { id: 'cleanse', label: '清洁' },
  { id: 'moisturize', label: '保湿' },
  { id: 'sunscreen', label: '防晒' },
  { id: 'serum', label: '精华' },
  { id: 'acid', label: '刷酸' },
  { id: 'retinol', label: 'A 醇' },
  { id: 'mask', label: '面膜' },
]
