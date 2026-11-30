import type { ChatMessage, DayLog, LLMConfig, SkinProfile } from '../types'
import { buildAdvice } from '../data/rules'
import {
  CONCERN_LABEL,
  DIET_OPTIONS,
  FEEL_OPTIONS,
  MOOD_OPTIONS,
  SCORE_ROWS,
  SENSITIVITY_LABEL,
  SKINCARE_OPTIONS,
  SKIN_TYPE_LABEL,
} from './labels'

const SYSTEM_PROMPT = `你是「小肤」，一个陪大学生记录皮肤状态的护肤生活助手。
用户会告诉你今天吃了什么、睡得怎么样、皮肤有什么感受。你会收到肤质档案、当天记录和规则引擎给出的建议。

写作要求：
1. 用中文口语，像朋友聊天，不要用 Markdown 标题或项目符号，步骤可以用「1. 2.」。
2. 先接住用户的场景，再结合肤质解释，然后给出 2 到 3 个今天就能做的动作，最后提醒作息。
3. 只能基于「规则建议」发挥，不要新增诊断、药物、品牌或疗效承诺，也不要编造用户没说的信息。
4. 信息不足时，先用一句话追问，再给通用建议。
5. 控制在 180 字以内，不要复述用户的原话。`

const dietLabel = new Map(DIET_OPTIONS.map((item) => [item.id, item.label]))
const skincareLabel = new Map(SKINCARE_OPTIONS.map((item) => [item.id, item.label]))
const feelLabel = new Map(FEEL_OPTIONS.map((item) => [item.id, item.label]))
const moodLabel = new Map(MOOD_OPTIONS.map((item) => [item.id, item.label]))

function labels(list: string[], map: Map<string, string>): string {
  return list.length > 0 ? list.map((id) => map.get(id) ?? id).join('、') : '未提到'
}

function buildContext(profile: SkinProfile, log: DayLog): string {
  const concerns = profile.concerns.map((item) => CONCERN_LABEL[item]).join('、') || '暂无'
  const scores = SCORE_ROWS.map((row) => `${row.label} ${profile.scores[row.key]}`).join('，')
  const sleep = log.sleepHours > 0 ? `${log.sleepHours} 小时` : '未提到'
  const exercise = log.exercise ? '有运动' : '未提到'

  const advice = buildAdvice(profile, log)
    .slice(0, 2)
    .map((item, index) => `${index + 1}. ${item.title}：${item.action}（原因：${item.reason}）`)
    .join('\n')

  return `【肤质档案】${SKIN_TYPE_LABEL[profile.skinType]}，${SENSITIVITY_LABEL[profile.sensitivity]}；主要关注：${concerns}
【皮肤参数】${scores}
【今天的记录】饮食：${labels(log.diet, dietLabel)}；心情：${labels(log.mood ?? [], moodLabel)}；睡眠：${sleep}；运动：${exercise}；护肤：${labels(log.skincare, skincareLabel)}；皮肤感受：${labels(log.feel, feelLabel)}
【规则建议】
${advice}`
}

function clean(text: string): string {
  return text
    .replace(/\*\*/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .trim()
}

export function hasLLMConfig(config: LLMConfig | null): config is LLMConfig {
  return Boolean(config && config.baseUrl.trim() && config.model.trim() && config.apiKey.trim())
}

async function postChat(
  messages: { role: string; content: string }[],
  config: LLMConfig,
  timeout = 15000,
): Promise<string | null> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeout)

  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages,
        config: {
          baseUrl: config.baseUrl.trim().replace(/\/+$/, ''),
          model: config.model.trim(),
          apiKey: config.apiKey.trim(),
        },
      }),
      signal: controller.signal,
    })
    if (!response.ok) return null
    const data = (await response.json()) as { text?: string }
    if (typeof data.text !== 'string') return null
    const text = clean(data.text)
    return text.length > 0 ? text : null
  } catch {
    return null
  } finally {
    window.clearTimeout(timer)
  }
}

export async function askLLM(params: {
  history: ChatMessage[]
  userText: string
  profile: SkinProfile
  log: DayLog
  config: LLMConfig
}): Promise<string | null> {
  const history = params.history
    .filter((message) => message.id !== 'greeting')
    .slice(-6)
    .map((message) => ({ role: message.role, content: message.text }))

  const messages = [
    {
      role: 'system',
      content: `${SYSTEM_PROMPT}\n\n【本次上下文】\n${buildContext(params.profile, params.log)}`,
    },
    ...history,
    { role: 'user', content: params.userText },
  ]

  return postChat(messages, params.config)
}

export async function testLLM(config: LLMConfig): Promise<boolean> {
  const text = await postChat([{ role: 'user', content: '只回复：连接正常' }], config, 12000)
  return Boolean(text)
}

// 打开应用时的主动关怀：让模型用一句话打招呼，并主动问一下心情和吃喝。
// 只在配置了 Key、且当天还没聊过时调用一次，避免反复消耗 token。
export async function askGreeting(params: {
  profile: SkinProfile
  config: LLMConfig
}): Promise<string | null> {
  const skin = SKIN_TYPE_LABEL[params.profile.skinType]
  const system = `你是「小肤」，用户的护肤生活小助手。用户刚打开应用，你要主动打一声招呼。
要求：
1. 一句话，不超过 60 字，中文口语，像朋友聊天。
2. 结合用户是${skin}，主动关心一下他今天的心情，再顺带问一句吃了什么。
3. 只输出这一句话，不要 Markdown、不要项目符号、不要换行、不要给建议清单。`

  return postChat(
    [
      { role: 'system', content: system },
      { role: 'user', content: '我开始用今天的小肤了。' },
    ],
    params.config,
    12000,
  )
}
