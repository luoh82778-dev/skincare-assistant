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

export interface SkinDiagnosis {
  issues: DiagnosisIssue[]
  summary: string
  suggestion: string
  detectedAt: string
}
