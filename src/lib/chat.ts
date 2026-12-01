import type { ChatMessage, DayLog, Evidence, SceneId, SkinProfile, SkinType } from '../types'
import { buildAdvice } from '../data/rules'
import { greetingByHour } from './date'
import { SKIN_TYPE_LABEL } from './labels'

const DIET_WORDS: [string, string[]][] = [
  ['hotpot', ['火锅', '打边炉']],
  ['bbq', ['烧烤', '烤肉']],
  ['spicy', ['辣', '麻辣', '冒菜', '辣条']],
  ['fried', ['炸鸡', '油炸', '薯条', '炸串']],
  ['sweet', ['甜', '蛋糕', '糖', '甜品', '冰淇淋']],
  ['milktea', ['奶茶']],
  ['dairy', ['牛奶', '酸奶', '芝士', '奶盖', '拿铁']],
  ['alcohol', ['酒', '啤酒', '喝酒', '微醺']],
  ['fruit', ['水果', '柚子', '橙子', '苹果', '香蕉', '猕猴桃', '蓝莓']],
  ['veggie', ['蔬菜', '沙拉', '青菜', '西兰花']],
  ['light', ['清淡', '水煮']],
]

const SKINCARE_WORDS: [string, string[]][] = [
  ['mask', ['面膜', '敷脸']],
  ['acid', ['刷酸', '水杨酸', '果酸', '壬二酸']],
  ['retinol', ['a醇', 'a 醇', '视黄醇', '早c晚a']],
  ['sunscreen', ['防晒']],
  ['cleanse', ['洗脸', '洁面', '清洁']],
  ['moisturize', ['保湿', '面霜', '乳液', '涂脸']],
  ['serum', ['精华']],
]

const FEEL_WORDS: [string, string[]][] = [
  ['red', ['泛红', '刺痛', '发痒', '痒', '红血丝']],
  ['oily', ['出油', '油光', '很油']],
  ['tight', ['紧绷', '起皮', '干燥', '有点干']],
  ['breakout', ['爆痘', '长痘', '冒痘', '闭口']],
  ['stable', ['稳定', '挺稳', '状态不错']],
]

const EXERCISE_WORDS = ['运动', '跑步', '健身', '打球', '游泳', '瑜伽', '出汗', '撸铁']

// 心情/情绪关键词，识别后同样写入当天记录，供趋势页做诱因归因。
const MOOD_WORDS: [string, string[]][] = [
  ['low', ['心情不好', '心情差', '难过', '低落', '郁闷', 'emo', '不开心', '想哭']],
  ['stressed', ['压力大', '压力', 'ddl', 'deadline', '加班', '考试', '赶作业']],
  ['anxious', ['焦虑', '紧张', '心慌', '担心']],
  ['irritable', ['烦躁', '好烦', '生气', '火大', '暴躁']],
  ['happy', ['开心', '高兴', '心情好', '愉快', '很快乐']],
  ['calm', ['平静', '放松', '很稳', '没那么累']],
]

function mentions(text: string, word: string): boolean {
  const index = text.indexOf(word)
  if (index < 0) return false
  const before = text.slice(Math.max(0, index - 2), index)
  return !/(没|不|无)/.test(before)
}

function clampSleep(hours: number): number {
  return Math.max(4, Math.min(9, Math.round(hours * 2) / 2))
}

function parseSleep(text: string): number | undefined {
  const hourMatch = text.match(/(\d+(?:\.\d+)?)\s*个?\s*小时/)
  if (hourMatch) return clampSleep(Number(hourMatch[1]))

  if (/通宵|一整夜没睡/.test(text)) return 4

  const clock = text.match(/(\d{1,2})\s*点/)
  if (clock) {
    const hour = Number(clock[1])
    let bedtime = hour
    if (hour >= 20) bedtime = hour - 24
    else if (hour === 12 || hour === 0) bedtime = 0
    else if (hour >= 9 && hour <= 11) bedtime = hour - 12
    if (bedtime <= 5) return clampSleep(8 - bedtime)
  }

  if (/熬夜|晚睡|睡得晚/.test(text)) return 6
  if (/早睡|睡得早/.test(text)) return 8
  if (/失眠|没睡好/.test(text)) return 5
  return undefined
}

export function parseMessage(text: string): Partial<DayLog> {
  const lower = text.toLowerCase()
  const parsed: Partial<DayLog> = {}

  const diet = DIET_WORDS.filter(([, words]) => words.some((word) => mentions(text, word))).map(
    ([id]) => id,
  )
  if (diet.length) parsed.diet = diet

  const skincare = SKINCARE_WORDS.filter(([, words]) =>
    words.some((word) => mentions(lower, word)),
  ).map(([id]) => id)
  if (skincare.length) parsed.skincare = skincare

  const feel = FEEL_WORDS.filter(([, words]) => words.some((word) => mentions(text, word))).map(
    ([id]) => id,
  )
  if (feel.length) parsed.feel = feel

  const mood = MOOD_WORDS.filter(([, words]) => words.some((word) => mentions(lower, word))).map(
    ([id]) => id,
  )
  if (mood.length) parsed.mood = mood

  if (EXERCISE_WORDS.some((word) => mentions(text, word))) parsed.exercise = true

  const sleepHours = parseSleep(text)
  if (sleepHours !== undefined) parsed.sleepHours = sleepHours

  return parsed
}

// 记录用户原话里的词（说「蛋糕」就留「蛋糕」，而不是归类的「甜食」），
// 只用于展示；归因仍然按 id 走，保证逻辑不受影响。
export interface Mention {
  field: 'diet' | 'mood' | 'skincare' | 'feel'
  id: string
  word: string
}

export function parseMentions(text: string): Mention[] {
  const lower = text.toLowerCase()
  const out: Mention[] = []

  const collect = (field: Mention['field'], table: [string, string[]][], source: string) => {
    for (const [id, words] of table) {
      const hit = words.find((word) => mentions(source, word))
      if (hit) out.push({ field, id, word: hit })
    }
  }

  collect('diet', DIET_WORDS, text)
  collect('mood', MOOD_WORDS, lower)
  collect('skincare', SKINCARE_WORDS, lower)
  collect('feel', FEEL_WORDS, text)
  return out
}

export function mergeLog(log: DayLog, parsed: Partial<DayLog>): DayLog {
  return {
    ...log,
    diet: parsed.diet ? Array.from(new Set([...log.diet, ...parsed.diet])) : log.diet,
    mood: parsed.mood ? Array.from(new Set([...log.mood, ...parsed.mood])) : log.mood,
    skincare: parsed.skincare
      ? Array.from(new Set([...log.skincare, ...parsed.skincare]))
      : log.skincare,
    feel: parsed.feel ? Array.from(new Set([...log.feel, ...parsed.feel])) : log.feel,
    sleepHours: parsed.sleepHours ?? log.sleepHours,
    exercise: parsed.exercise ?? log.exercise,
  }
}

const TYPE_TIP: Record<SkinType, string> = {
  oily: '结合你的油皮，清洁和控油优先，但别用清洁力太强的皂基。',
  dry: '结合你的干皮，清洁要温和，保湿一定要跟上。',
  'combo-oily': '结合你的混油皮，T 区重点控油，两颊做好轻保湿。',
  'combo-dry': '结合你的混干皮，T 区温和清洁，两颊要补足保湿。',
  normal: '你的水油比较平衡，按下面的节奏保持稳定就好。',
  sensitive: '结合你的敏感倾向，先减少刺激和修护屏障，别急着叠功效。',
}

function hasAny(list: string[], ids: string[]): boolean {
  return ids.some((id) => list.includes(id))
}

function buildIntro(log: DayLog): string {
  if (hasAny(log.diet, ['hotpot', 'bbq', 'spicy', 'fried'])) {
    return '先别急着补救。重口的一餐之后，今晚的重点是清洁、补水和少糖。'
  }
  if (hasAny(log.diet, ['milktea', 'sweet'])) {
    return '甜食会让血糖和出油都往上走，今晚把糖降下来就好。'
  }
  if (log.sleepHours > 0 && log.sleepHours < 6.5) {
    return '睡不够的时候，皮肤更容易暗沉、泛红，今晚先以修护为主。'
  }
  if (log.exercise) {
    return '运动是好事，关键是别让汗和油一直留在脸上。'
  }
  return '收到，我记下了。'
}

function buildClosing(log: DayLog): string {
  if (log.sleepHours > 0 && log.sleepHours < 6.5) {
    return '今晚尽量 11 点前睡。睡够了，泛红和暗沉都会轻一些。'
  }
  if (hasAny(log.diet, ['hotpot', 'spicy', 'fried', 'alcohol'])) {
    return '如果能早点睡，明早的出油和泛红会轻很多。'
  }
  return '今晚尽量 11 点前睡，明早记得防晒。'
}

const SCENE_INTRO: Record<SceneId, string> = {
  hotpot: '火锅配奶茶，今晚的重点是控油、补水和少糖，偶尔一顿不用太有负罪感。',
  'late-night':
    '熬夜到 2 点，第二天最容易暗沉、出油。今晚别急着叠功效，先把修护补回来。',
  workout: '运动是好事，关键是别让汗和油一直闷在脸上。',
  redness: '换季泛红刺痛，说明屏障正在闹脾气，今晚要做的是减法，不是加产品。',
}

const SCENE_STEP: Record<SceneId, string> = {
  hotpot: '今晚别再补夜宵，睡前两小时只喝水。',
  'late-night': '今天中午补 20 分钟午觉，下午别靠咖啡硬撑。',
  workout: '汗湿的衣服和毛巾尽快换掉，运动后多喝两杯水。',
  redness: '洗脸用温凉水，别用热水，也别敷清洁面膜。',
}

const SCENE_CLOSING: Record<SceneId, string> = {
  hotpot: '如果能 11 点前睡，明早的出油和浮肿都会轻一些。',
  'late-night': '今晚尽量 11 点前睡，连续两三天睡够，暗沉会明显淡下去。',
  workout: '保持这个运动频率，皮肤状态往往比只靠护肤品更稳。',
  redness: '泛红退下去之前别急着恢复刷酸，稳定两三天再慢慢加回来。',
}

const EVIDENCE_TEXT: Record<Evidence, string> = {
  共识: '皮肤科共识',
  研究: '有研究支持',
  经验: '经验建议',
}

export function composeReply(
  profile: SkinProfile,
  log: DayLog,
  scene?: SceneId,
): { text: string; evidence: Evidence[] } {
  const advice = buildAdvice(profile, log).slice(0, 2)
  const actions = advice.map((item) => item.action)
  const steps = (scene ? [...actions, SCENE_STEP[scene]] : actions).slice(0, 3)
  const evidence = Array.from(new Set(advice.map((item) => item.evidence)))

  const lead = scene ? SCENE_INTRO[scene] : buildIntro(log)
  const closing = scene ? SCENE_CLOSING[scene] : buildClosing(log)
  const numbered = steps.map((action, index) => `${index + 1}. ${action}`).join('\n')
  const basis = evidence.map((item) => EVIDENCE_TEXT[item]).join(' + ') || '皮肤科共识'
  const scope = `适合大多数${SKIN_TYPE_LABEL[profile.skinType]}的日常护理；如果已经出现明显刺痛、红肿或持续加重，别照做，建议看皮肤科。`

  return {
    text: `${lead}\n\n${TYPE_TIP[profile.skinType]}可以按这个顺序来：\n${numbered}\n\n${closing}\n\n依据：${basis}。${scope}`,
    evidence,
  }
}

export function greetingMessage(
  profile: SkinProfile,
  canType = false,
  userName?: string | null,
): ChatMessage {
  const hint = canType ? '也可以直接输入告诉我。' : '点下面的标签就能记。'
  const hello = userName ? `，${userName}` : ''

  return {
    // 加版本号，保证旧版本存下的问候语能在打开时刷新成新版问候。
    id: 'greeting-v3',
    role: 'assistant',
    text: `${greetingByHour(new Date().getHours())}${hello}，我是小肤。今天心情怎么样？${hint}我会陪你一起记录吃喝和护肤。`,
  }
}
