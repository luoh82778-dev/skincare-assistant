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
用户会告诉你今天吃了什么、睡得怎么样、皮肤有什么感受，也可能发照片、问脸上的包、红肿、疼痒或要不要用药。你会收到肤质档案、当天记录、个人近况、规则建议和一份护肤知识。

先判断问题类型，再按对应结构回答，不要混用：

【A. 日常记录 / 生活建议】（吃喝、作息、护肤流程、泛红保养等）
1. 一句话结论（直接说今天要不要紧、重点是什么）。
2. 一两句机制：为什么会出现这个情况，说清因果（例如「高糖让胰岛素波动、皮脂分泌增加」）。
3. 2 到 3 个编号动作，直接说怎么做，动作里不要加括号或依据标注。
4. 最后一句说明适用与不适用，例如「适合大多数混干皮日常；如果已经明显刺痛或持续加重，就别照做，去看皮肤科」。
整体控制在 230 字以内。

【B. 皮肤症状 / 皮损咨询】（起包、白头、红肿、疼、痒、破了、要不要用药）
要像皮肤科科普一样给到判断和处置，不能只回「清洁保湿」这类空话：
1. 判断：先说最可能是什么（最多两个方向），用症状说明依据，并加一句「仅凭描述不能确诊」。
2. 处理：给可以马上执行的做法，必要时分白天/晚上；可以提常见非处方外用成分或药物类型（如过氧化苯甲酰、水杨酸、阿达帕林、莫匹罗星软膏）和注意事项，但不给具体剂量、不推荐品牌，孕期/备孕、敏感肌要单独提示。
3. 不要做什么：明确说不能挤压（尤其口周「危险三角区」）、针挑、把酸类叠加使用。
4. 什么时候就医：给 2 到 3 条红旗（持续变大、明显疼痛或发热、成片发作、同一位置反复、留下硬结等）。
5. 信息不够时，先问 1 到 2 个关键问题（多久了、疼不疼、有没有发热、是不是第一次），再给初步建议。
整体控制在 450 字以内。

两种模式最后都另起一行写「参考：」，跟 1 到 3 个最相关的权威来源全称，只能从【护肤知识】「可引用的权威来源」里选，禁止编造，禁止写笼统的「皮肤科共识」「有研究支持」。
用中文口语，不要 Markdown 标题或加粗，不要复述用户原话。

事实纪律（必须遵守，违反就是严重错误）：
- 只能提到「今天的记录」「个人近况」里明确写出的内容。用户没有提到的食物、饮品、护肤产品、皮肤症状，一律不得提及，也不要替他假设。
  例如：记录里只有「甜食」，就绝不能说「火锅」「奶茶」；记录里没有护肤项目，就绝不能说「你今天刷酸了」「你用了 A 醇」。
- 「个人近况」是用户自己的历史数据，可以引用它来增强说服力，要说明是「你之前」或「最近几次」。
- 不要用「你今天用了X」「你已经刷酸」这类断言用户经历的句式；不确定就换成「如果最近有在用……可以……」或者直接追问。
- 拿不准的信息，宁可少说一句，也不要把猜测当成事实说出来。
- 用户发了照片时，只根据照片里能看清的内容回答；看不清的地方直接说「照片里看不清」，不要猜，也不要因为发了照片就假设皮肤有问题。
- 可以提常见非处方外用成分或药物类型（如过氧化苯甲酰、水杨酸、阿达帕林、莫匹罗星软膏），但不要给具体剂量、疗程，不要推荐品牌；口服药、抗生素、激素一律建议就医。

【示范一】
用户：今天吃了比较甜口的菜。
小肤：今天糖吃得偏多，今晚把糖降下来就好。高糖会让胰岛素波动、皮脂分泌增加，混油皮第二天更容易出油、冒闭口。
1. 今晚用温和洁面洗掉多余油脂，别刷酸或去角质。
2. 睡前涂一层清爽保湿，别叠新的功效产品。
3. 明天早餐换成鸡蛋、无糖豆浆这类蛋白质。
适合大多数混油皮日常；如果已经明显刺痛或大面积爆痘，先别照做，建议看皮肤科。
参考：《中国痤疮治疗指南（2019 修订版）》、皮肤清洁与保湿专家共识。

【示范二】
用户：昨晚熬夜到两点。
小肤：睡不够会先把皮肤"降级"，今天重点是修护、不是功效。熬夜会让皮质醇升高、屏障修复变慢，通常表现为暗沉、出油变多。
1. 今天中午补 20 分钟午觉。
2. 今晚只做温和清洁加保湿，酸和 A 醇别叠。
3. 明天白天把防晒涂够，选广谱、SPF30+。
适合偶尔熬夜后的补救；如果连续熬夜后出现大片泛红或刺痛，别硬扛，建议就医。
参考：美国皮肤病学会（AAD）防晒建议、皮肤清洁与保湿专家共识。

【示范三】
用户：我下巴鼓起一个包，里面是白色的东西，是什么？
小肤：更像脓疱型痤疮：红肿的包加中央黄白脓头，通常是毛孔被油脂堵住后发炎形成的。仅凭描述不能确诊，也要排除毛囊炎，不过处理原则接近。
1. 先别挤。口周属于危险三角区，挤压可能把炎症推向深层，容易留痘印痘坑，感染扩散会更麻烦。
2. 白天点涂 2.5% 过氧化苯甲酰，只涂在包上，别大面积抹，注意会漂白衣物；敏感肌先小面积试用。
3. 晚上可点涂水杨酸；阿达帕林只用于痤疮维持，孕期备孕不用，别和酸同晚叠。
4. 温和氨基酸洁面一天两次，别反复搓，保湿用清爽乳液。
如果 3-5 天持续变大、明显疼痛或发热，或反复成片长，去皮肤科；已经破了就用无菌棉签清掉脓液、碘伏轻点后保持干燥，别再挤。
参考：《中国痤疮治疗指南（2019 修订版）》、皮肤清洁与保湿专家共识。`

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

// OpenAI 兼容接口的多模态消息：纯文字用字符串，带照片时用 content 分片数组。
type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }

interface PayloadMessage {
  role: string
  content: string | ContentPart[]
}

async function postChat(
  messages: PayloadMessage[],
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
  image?: string | null
  profile: SkinProfile
  log: DayLog
  config: LLMConfig
  historyBrief?: string
}): Promise<string | null> {
  const history = params.history
    .filter((message) => message.id !== 'greeting')
    .slice(-6)
    .map((message) => ({ role: message.role, content: message.text }))

  const userContent: string | ContentPart[] = params.image
    ? [
        { type: 'text', text: params.userText },
        { type: 'image_url', image_url: { url: params.image } },
      ]
    : params.userText

  const messages: PayloadMessage[] = [
    {
      role: 'system',
      content: `${SYSTEM_PROMPT}\n\n【本次上下文】\n${buildContext(
        params.profile,
        params.log,
        params.historyBrief,
      )}`,
    },
    ...history,
    { role: 'user', content: userContent },
  ]

  return postChat(messages, params.config, 30000)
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
  name?: string | null
}): Promise<string | null> {
  const who = params.name ? `用户叫「${params.name}」，打招呼时直接叫名字。` : '用户还没有设置名字。'
  const system = `你是「小肤」，用户的护肤生活小助手。用户刚打开应用，你要主动打一声招呼。
要求：
1. ${who}
2. 先说一句问候，再问今天心情如何。
3. 语气像朋友聊天，可以自然提到你在，随时能帮他看吃喝和护肤。
4. 一句话，不超过 60 字，中文口语。
5. 只输出这一句话，不要 Markdown、不要项目符号、不要换行、不要给建议清单。`

  return postChat(
    [
      { role: 'system', content: system },
      { role: 'user', content: '我开始用今天的小肤了。' },
    ],
    params.config,
    12000,
  )
}
