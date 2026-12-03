import type { DayLog, SkinDiagnosis } from '../types'
import { keyToDate, lastNDays, todayKey } from './date'
import { diffIssues, scoreDiagnosis } from './trend'

// 归因全部在本地计算，不依赖大模型：先看某天有没有这个行为，再看第二天的分数变化。
export interface Attribution {
  id: string
  label: string
  avgDelta: number
  samples: number
}

export interface AttributionResult {
  items: Attribution[]
  recordedDays: number
}

export interface Reminder {
  tone: 'worse' | 'better' | 'remind'
  title: string
  text: string
}

const BEHAVIORS: { id: string; label: string; test: (log: DayLog) => boolean }[] = [
  { id: 'milktea', label: '喝奶茶', test: (log) => log.diet.includes('milktea') },
  { id: 'sweet', label: '吃甜食', test: (log) => log.diet.includes('sweet') },
  {
    id: 'heavy',
    label: '火锅烧烤等重口',
    test: (log) => ['hotpot', 'bbq', 'spicy', 'fried'].some((id) => log.diet.includes(id)),
  },
  { id: 'dairy', label: '吃奶制品', test: (log) => log.diet.includes('dairy') },
  { id: 'alcohol', label: '喝酒', test: (log) => log.diet.includes('alcohol') },
  {
    id: 'late-sleep',
    label: '睡不足 6.5 小时',
    test: (log) => log.sleepHours > 0 && log.sleepHours < 6.5,
  },
  {
    id: 'mood-low',
    label: '心情低落',
    test: (log) => log.mood.includes('low'),
  },
  {
    id: 'mood-stress',
    label: '压力大 / 焦虑',
    test: (log) => log.mood.includes('stressed') || log.mood.includes('anxious'),
  },
  { id: 'exercise', label: '有运动', test: (log) => log.exercise || log.exerciseMinutes > 0 },
]

function dayGap(from: string, to: string): number {
  return Math.round((keyToDate(to).getTime() - keyToDate(from).getTime()) / 86400000)
}

// 只统计「今天有记录、明天也测了肤」的连续两天，避免把隔了好几天的变化算进去。
export function buildAttribution(
  history: Record<string, SkinDiagnosis>,
  logs: Record<string, DayLog>,
  windowDays = 14,
): AttributionResult {
  const points = lastNDays(windowDays)
    .filter((key) => history[key] && logs[key])
    .map((key) => ({ key, score: scoreDiagnosis(history[key]), log: logs[key] }))

  const pairs: { delta: number; log: DayLog }[] = []
  for (let i = 0; i < points.length - 1; i += 1) {
    const current = points[i]
    const next = points[i + 1]
    if (dayGap(current.key, next.key) !== 1) continue
    pairs.push({ delta: next.score - current.score, log: current.log })
  }

  const items: Attribution[] = []
  for (const behavior of BEHAVIORS) {
    const matched = pairs.filter((pair) => behavior.test(pair.log))
    if (matched.length < 2) continue
    const avg = matched.reduce((sum, pair) => sum + pair.delta, 0) / matched.length
    if (Math.abs(avg) < 3) continue
    items.push({
      id: behavior.id,
      label: behavior.label,
      avgDelta: Math.round(avg),
      samples: matched.length,
    })
  }

  items.sort((a, b) => Math.abs(b.avgDelta) - Math.abs(a.avgDelta))
  return { items: items.slice(0, 3), recordedDays: points.length }
}

// 问题 → 今晚能做的动作。提醒的正文由检测到的问题决定，不是一句固定模板。
const ISSUE_ACTION: Record<string, string> = {
  长痘: '别挤，温和清洁后做好保湿。',
  闭口: '别挤，温和清洁后做好保湿。',
  黑头: '温和清洁就好，别用撕拉面膜。',
  出油: '控制清洁力度，洗完及时补水。',
  暗沉: '今晚早点睡，白天把防晒涂够。',
  泛红: '精简护肤，先停掉酸和去角质。',
  干燥起皮: '洗完趁脸微湿就涂保湿。',
  毛孔粗大: '清洁到位，别频繁去角质。',
  敏感: '先修护屏障，别叠新功效。',
  红血丝: '精简护肤，别叠刺激成分。',
  肤色不均: '白天严格防晒，先别再叠美白。',
  痘印: '白天防晒比猛上美白更重要。',
  色斑: '白天把防晒涂够，别急着上强效美白。',
  痘坑: '别抠别挤，保湿和防晒先做稳。',
  细纹干纹: '先补水，洗完趁湿涂保湿。',
  粗糙颗粒感: '温和清洁，别频繁去角质。',
  黑眼圈: '今晚早点睡，别再熬到后半夜。',
  眼袋: '睡前少喝水，保证睡眠时间。',
  痘印色斑: '白天防晒比猛上美白更重要。',
}

const FALLBACK_ACTION = '今晚先做基础清洁和保湿，别叠功效。'

// 今日页的主动提醒：比较最近两次测肤结果，按检测到的问题给出动作。
export function buildReminder(history: Record<string, SkinDiagnosis>): Reminder | null {
  // 今天还没测肤：不展示「比昨天好了一点」这类前天→昨天的对比，放到今天看不真实；
  // 直接提醒去测今天的肤。测过今天之后，下面的当天对比才会生效。
  if (!history[todayKey()]) {
    return {
      tone: 'remind',
      title: '今天还没有测肤',
      text: '快去试试吧，看看今天皮肤状态怎么样。',
    }
  }

  const points = lastNDays(7)
    .filter((key) => history[key])
    .map((key) => ({ key, diagnosis: history[key], score: scoreDiagnosis(history[key]) }))

  if (points.length < 2) return null
  const latest = points[points.length - 1]
  const previous = points[points.length - 2]
  if (dayGap(previous.key, latest.key) !== 1) return null

  const delta = latest.score - previous.score
  const issues = latest.diagnosis.issues

  if (delta <= -4) {
    const focus = issues.slice(0, 2).map((issue) => issue.name).join('、')
    const actions = Array.from(
      new Set(issues.map((issue) => ISSUE_ACTION[issue.name]).filter(Boolean)),
    ).slice(0, 2)
    return {
      tone: 'worse',
      title: '皮肤比昨天差了点',
      text: `${focus ? `主要变化在${focus}。` : '整体分数下降了。'}${
        actions.length > 0 ? actions.join('') : FALLBACK_ACTION
      }`,
    }
  }

  if (delta >= 4) {
    const relieved = diffIssues(previous.diagnosis, latest.diagnosis).removed.slice(0, 2)
    return {
      tone: 'better',
      title: '比昨天好了一点',
      text: `${
        relieved.length > 0 ? `${relieved.join('、')}这次没那么明显了。` : ''
      }保持现在的清洁、保湿和作息，别急着加新产品。`,
    }
  }

  return null
}
