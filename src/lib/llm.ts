import type { ChatMessage, DayLog, LLMConfig, SkinProfile } from '../types'
import { buildAdvice } from '../data/rules'
import { SKIN_KNOWLEDGE } from '../data/knowledge'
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
用户会告诉你今天吃了什么、睡得怎么样、皮肤有什么感受。你会收到肤质档案、当天记录、个人近况、规则建议和一份护肤知识。

回答固定按这个顺序，不要打乱：
1. 一句话结论（直接说今天要不要紧、重点是什么）。
2. 一两句机制：为什么会出现这个情况，说清因果（例如「高糖让胰岛素波动、皮脂分泌增加」）。
3. 2 到 3 个编号动作，每个动作后用括号标注依据：有权威来源的，用【护肤知识】「可引用的权威来源」里的具体标签（如 中国痤疮指南、敏感共识、AAD 防晒、Cochrane 综述），属于一般生活经验的标「经验建议」。禁止写笼统的「皮肤科共识」「有研究支持」，禁止编造来源。
4. 最后一句说明适用与不适用，例如「适合大多数混干皮日常；如果已经明显刺痛或持续加重，就别照做，去看皮肤科」。
整体控制在 200 字以内，用中文口语，不要 Markdown 标题或项目符号，不要复述用户原话。

事实纪律（必须遵守，违反就是严重错误）：
- 只能提到「今天的记录」「个人近况」里明确写出的内容。用户没有提到的食物、饮品、护肤产品、皮肤症状，一律不得提及，也不要替他假设。
  例如：记录里只有「甜食」，就绝不能说「火锅」「奶茶」；记录里没有护肤项目，就绝不能说「你今天刷酸了」「你用了 A 醇」。
- 「个人近况」是用户自己的历史数据，可以引用它来增强说服力，要说明是「你之前」或「最近几次」。
- 不要用「你今天用了X」「你已经刷酸」这类断言用户经历的句式；不确定就换成「如果最近有在用……可以……」或者直接追问。
- 拿不准的信息，宁可少说一句，也不要把猜测当成事实说出来。

【示范一】
用户：今天吃了比较甜口的菜。
小肤：今天糖吃得偏多，今晚把糖降下来就好。高糖会让胰岛素波动、皮脂分泌增加，中国痤疮指南也把高糖列为痤疮诱因，混油皮第二天更容易出油、冒闭口（中国痤疮指南）。
1. 今晚用温和洁面洗掉多余油脂，别刷酸或去角质（保湿清洁共识）。
2. 睡前涂一层清爽保湿，别叠新的功效产品（经验建议）。
3. 明天早餐换成鸡蛋、无糖豆浆这类蛋白质（经验建议）。
适合大多数混油皮日常；如果已经明显刺痛或大面积爆痘，先别照做，建议看皮肤科。

【示范二】
用户：昨晚熬夜到两点。
小肤：睡不够会先把皮肤"降级"，今天重点是修护、不是功效。熬夜会让皮质醇升高、屏障修复变慢，通常表现为暗沉、出油变多。
1. 今天中午补 20 分钟午觉（经验建议）。
2. 今晚只做温和清洁加保湿，酸和 A 醇别叠（保湿清洁共识）。
3. 明天白天把防晒涂够，选广谱、SPF30+（AAD 防晒）。
适合偶尔熬夜后的补救；如果连续熬夜后出现大片泛红或刺痛，别硬扛，建议就医。`

const dietLabel = new Map(DIET_OPTIONS.map((item) => [item.id, item.label]))
const skincareLabel = new Map(SKINCARE_OPTIONS.map((item) => [item.id, item.label]))
const feelLabel = new Map(FEEL_OPTIONS.map((item) => [item.id, item.label]))
const moodLabel = new Map(MOOD_OPTIONS.map((item) => [item.id, item.label]))

function labels(list: string[], map: Map<string, string>): string {
  return list.length > 0 ? list.map((id) => map.get(id) ?? id).join('、') : '未提到'
}

function buildContext(profile: SkinProfile, log: DayLog, historyBrief?: string): string {
  const concerns = profile.concerns.map((item) => CONCERN_LABEL[item]).join('、') || '暂无'
  const scores = SCORE_ROWS.map((row) => `${row.label} ${profile.scores[row.key]}`).join('，')
  const sleep = log.sleepHours > 0 ? `${log.sleepHours} 小时` : '用户今天没有提到'
  const exercise = log.exercise ? '有运动' : '用户今天没有提到'

  const advice = buildAdvice(profile, log)
    .slice(0, 2)
    .map((item, index) => `${index + 1}. ${item.title}：${item.action}（原因：${item.reason}）`)
    .join('\n')

  const personal = historyBrief?.trim() || '还没有足够的历史记录，暂时无法引用个人数据。'

  return `【肤质档案】${SKIN_TYPE_LABEL[profile.skinType]}，${SENSITIVITY_LABEL[profile.sensitivity]}；主要关注：${concerns}
【皮肤参数】${scores}
【今天的记录】饮食：${labels(log.diet, dietLabel)}；心情：${labels(log.mood ?? [], moodLabel)}；睡眠：${sleep}；运动：${exercise}；护肤：${labels(log.skincare, skincareLabel)}；皮肤感受：${labels(log.feel, feelLabel)}
（以上记录里没有提到的项目，不要提及，也不要猜测用户做过。）
【个人近况（用户自己的历史数据，可引用增强说服力）】${personal}
【规则建议】
${advice}
【护肤知识】
${SKIN_KNOWLEDGE}`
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
  historyBrief?: string
}): Promise<string | null> {
  const history = params.history
    .filter((message) => message.id !== 'greeting')
    .slice(-6)
    .map((message) => ({ role: message.role, content: message.text }))

  const messages = [
    {
      role: 'system',
      content: `${SYSTEM_PROMPT}\n\n【本次上下文】\n${buildContext(
        params.profile,
        params.log,
        params.historyBrief,
      )}`,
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
