export type SkinType = 'dry' | 'oily' | 'combo-oily' | 'combo-dry' | 'normal' | 'sensitive'
export type Sensitivity = 'low' | 'mid' | 'high'
export type Concern = 'acne' | 'redness' | 'dullness' | 'dryness' | 'aging'

export interface SkinScores {
  oil: number
  hydration: number
  sensitivity: number
  acne: number
  dullness: number
  tolerance: number
}

export interface SkinProfile {
  skinType: SkinType
  sensitivity: Sensitivity
  concerns: Concern[]
  scores: SkinScores
  createdAt: string
}

export interface DayLog {
  date: string
  diet: string[]
  // 情绪也会影响皮肤（压力、低落容易泛红爆痘），单独记一栏用于归因。
  mood: string[]
  sleepHours: number
  exercise: boolean
  exerciseMinutes: number
  skincare: string[]
  feel: string[]
  note: string
}

export type Evidence = '共识' | '研究' | '经验'
export type AdviceKind = 'care' | 'avoid' | 'remind'

export interface Advice {
  id: string
  title: string
  action: string
  reason: string
  evidence: Evidence
  priority: number
  kind: AdviceKind
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  evidence?: Evidence[]
}

export interface LLMConfig {
  baseUrl: string
  model: string
  apiKey: string
}

export type SceneId = 'hotpot' | 'late-night' | 'workout' | 'redness'

export type DiagnosisSeverity = '轻' | '中' | '重'

export interface DiagnosisIssue {
  id: string
  name: string
  severity: DiagnosisSeverity
  note: string
}

// 从照片像素本地算出来的客观指标，不依赖大模型，也不上传原图。
// ita/redness/shine 是趋势页展示的三条曲线，lightness/texture 留作辅助参考。
export interface SkinMetrics {
  lightness: number // L* 亮度（CIELAB）
  ita: number // ITA° 肤色深浅角，越大越白
  redness: number // a* 红度，越大越泛红
  shine: number // 高光像素占比 %，越大越油光
  texture: number // 纹理强度 0-100，越大越粗糙
}

export interface SkinDiagnosis {
  issues: DiagnosisIssue[]
  summary: string
  suggestion: string
  detectedAt: string
  metrics?: SkinMetrics
}
