import type { Advice, DayLog, SkinProfile } from '../types'

interface Rule {
  id: string
  when: (profile: SkinProfile, log: DayLog) => boolean
  priority: number
  kind: Advice['kind']
  evidence: Advice['evidence']
  title: string
  action: string
  reason: string
}

const has = (list: string[], id: string) => list.includes(id)
const anyOf = (list: string[], ids: string[]) => ids.some((id) => list.includes(id))

const RULES: Rule[] = [
  {
    id: 'acid-retinol',
    when: (_profile, log) => has(log.skincare, 'acid') && has(log.skincare, 'retinol'),
    priority: 98,
    kind: 'avoid',
    evidence: '共识',
    title: '今晚别把酸和 A 醇叠在一起',
    action: '只保留其中一个，另一个挪到明晚；用之前先做好保湿打底。',
    reason: '两者都会加速角质代谢，同一晚叠加更容易刺痛、泛红。',
  },
  {
    id: 'red-sensitive',
    when: (profile, log) => has(log.feel, 'red') && profile.sensitivity === 'high',
    priority: 94,
    kind: 'avoid',
    evidence: '共识',
    title: '已经泛红的时候，先做减法',
    action: '今晚只保留温和洁面和保湿；如果最近在用酸、A 醇或去角质，先停一停。',
    reason: '屏障不稳定时再叠功效型产品，泛红往往会拖得更久。',
  },
  {
    id: 'red-general',
    when: (profile, log) => has(log.feel, 'red') && profile.sensitivity !== 'high',
    priority: 88,
    kind: 'remind',
    evidence: '共识',
    title: '泛红的时候，先精简护肤',
    action: '今晚只做温和清洁和保湿；如果最近在用酸、A 醇或去角质，先停一停。',
    reason: '泛红说明皮肤正在受刺激，这时候做减法比叠加功效更稳妥。',
  },
  {
    id: 'spicy-sensitive',
    when: (profile, log) => anyOf(log.diet, ['spicy', 'hotpot']) && profile.sensitivity === 'high',
    priority: 90,
    kind: 'remind',
    evidence: '经验',
    title: '辛辣之后，别急着上强度',
    action: '今晚用温水洗脸，敷一层保湿就够，先别做清洁面膜或刷酸。',
    reason: '辛辣会让部分人短时间泛红发热，这时候再刺激皮肤更容易翻车。',
  },
  {
    id: 'late-sleep',
    when: (_profile, log) => log.sleepHours > 0 && log.sleepHours < 6.5,
    priority: 86,
    kind: 'remind',
    evidence: '共识',
    title: '睡不够的第二天，重点换一换',
    action: '今晚用修护型保湿，明天白天把防晒做足，别再加新的功效产品。',
    reason: '熬夜后皮肤更容易暗沉、出油，屏障修复速度也会变慢。',
  },
  {
    id: 'breakout',
    when: (profile, log) => has(log.feel, 'breakout') && profile.scores.acne >= 45,
    priority: 84,
    kind: 'care',
    evidence: '共识',
    title: '冒痘先别挤',
    action: '保持清洁，局部用含水杨酸的祛痘产品，观察两三天再判断。',
    reason: '挤压会把炎症推向更深层，留下痘印和痘坑的概率更高。',
  },
  {
    id: 'dull-feel',
    when: (_profile, log) => has(log.feel, 'dull'),
    priority: 83,
    kind: 'care',
    evidence: '共识',
    title: '暗沉先从防晒和作息入手',
    action: '白天把防晒涂够，今晚早点睡；先别叠加高浓度美白，避免刺激。',
    reason: '暗沉很多时候来自紫外线和睡眠不足，做好这两步比猛上功效更稳。',
  },
  {
    id: 'hotpot-oily',
    when: (profile, log) =>
      anyOf(log.diet, ['hotpot', 'bbq', 'spicy', 'fried']) && profile.scores.oil >= 60,
    priority: 82,
    kind: 'care',
    evidence: '经验',
    title: '火锅之后，先温和清洁',
    action: '今晚用温和洁面洗掉多余油脂，别急着刷酸或去角质。',
    reason: '高油高盐和辛辣可能让出油、泛红更明显，这时候再叠刺激更容易不适。',
  },
  {
    id: 'hotpot-general',
    when: (profile, log) =>
      anyOf(log.diet, ['hotpot', 'bbq', 'spicy']) && profile.scores.oil < 60,
    priority: 78,
    kind: 'care',
    evidence: '经验',
    title: '重口之后，温和清洁再补水',
    action: '睡前用温水洗脸，涂一层保湿；想吃点东西就选柚子、猕猴桃这类低糖水果，别再补甜饮。',
    reason: '高油高盐的一餐不一定立刻长痘，但及时清洁、补水和少糖能让第二天更稳。',
  },
  {
    id: 'tight-dry',
    when: (profile, log) => has(log.feel, 'tight') && profile.scores.hydration < 52,
    priority: 80,
    kind: 'care',
    evidence: '共识',
    title: '洗完脸紧绷，说明清洁过头了',
    action: '换成氨基酸洁面，洗完趁脸微湿就涂保湿，别等完全干透。',
    reason: '紧绷感通常来自清洁过度或保湿不足，长期会削弱屏障。',
  },
  {
    id: 'alcohol',
    when: (_profile, log) => has(log.diet, 'alcohol'),
    priority: 76,
    kind: 'remind',
    evidence: '经验',
    title: '喝完酒，今晚只补水',
    action: '多喝点水，护肤用保湿修护，别叠加去角质或高浓度功效。',
    reason: '酒精容易让皮肤缺水、泛红，第二天的状态通常会更差。',
  },
  {
    id: 'sugar-acne',
    when: (profile, log) => anyOf(log.diet, ['sweet', 'milktea']) && profile.scores.acne >= 50,
    priority: 74,
    kind: 'remind',
    evidence: '研究',
    title: '今天这口糖，皮肤会记一笔',
    action: '下一餐换成低糖水果或蛋白质，柚子、猕猴桃都行，别再补甜饮。',
    reason: '高糖饮食与痘痘存在相关性，控制总糖量比完全戒断更可持续。',
  },
  {
    id: 'dairy-acne',
    when: (profile, log) => has(log.diet, 'dairy') && profile.scores.acne >= 55,
    priority: 72,
    kind: 'remind',
    evidence: '研究',
    title: '奶制品可以先观察两周',
    action: '试着把奶茶和乳制品换成无糖豆乳或气泡水，记录皮肤变化。',
    reason: '部分人吃乳制品后痘痘会更活跃，但个体差异很大，值得自己验证。',
  },
  {
    id: 'no-sunscreen',
    when: (profile, log) =>
      log.skincare.length > 0 &&
      !has(log.skincare, 'sunscreen') &&
      (profile.scores.dullness >= 60 || profile.scores.acne >= 60),
    priority: 68,
    kind: 'remind',
    evidence: '共识',
    title: '白天那层防晒别省',
    action: '出门前涂够量，户外待久了记得补涂。',
    reason: '紫外线会让痘印更难退、暗沉更明显，是性价比最高的一步。',
  },
  {
    id: 'exercise',
    when: (_profile, log) => log.exercise,
    priority: 62,
    kind: 'care',
    evidence: '共识',
    title: '出汗后别让汗一直留在脸上',
    action: '运动结束 30 分钟内用清水或温和洁面清洁，再补一层保湿。',
    reason: '汗液和油脂长时间停留，容易闷痘和刺激皮肤。',
  },
  {
    id: 'mask',
    when: (_profile, log) => has(log.skincare, 'mask'),
    priority: 58,
    kind: 'remind',
    evidence: '共识',
    title: '面膜不是越勤越好',
    action: '每周 2–3 次就够，敷完 3 分钟内涂保湿锁水。',
    reason: '频繁敷面膜可能让角质层过度水合，反而更容易敏感。',
  },
  {
    id: 'fried',
    when: (_profile, log) => has(log.diet, 'fried'),
    priority: 54,
    kind: 'care',
    evidence: '经验',
    title: '油炸之后补点蔬菜和水',
    action: '下一餐加一份深色蔬菜，今天多喝两杯水。',
    reason: '高油饮食不一定立刻反映在脸上，但搭配蔬菜和水分能让状态更稳。',
  },
  {
    id: 'fruit',
    when: (_profile, log) => has(log.diet, 'fruit'),
    priority: 24,
    kind: 'care',
    evidence: '经验',
    title: '今天的水果吃对了',
    action: '继续保持，优先选蓝莓、猕猴桃这类低糖水果。',
    reason: '水果里的抗氧化物质对暗沉和痘印恢复有帮助，也比甜饮更友好。',
  },
  {
    id: 'stable',
    when: (_profile, log) => has(log.feel, 'stable'),
    priority: 20,
    kind: 'care',
    evidence: '共识',
    title: '今天状态不错，别折腾',
    action: '保持清洁、保湿、防晒三步，暂时不加新的功效产品。',
    reason: '稳定期最重要的不是加产品，而是维持住现在的节奏。',
  },
]

const DEFAULT_ADVICE: Advice = {
  id: 'baseline',
  priority: 0,
  kind: 'remind',
  evidence: '共识',
  title: '今天没有特别的雷区',
  action: '保持温和清洁、保湿、防晒三步就够了，不用额外叠加功效。',
  reason: '皮肤稳定的时候，少折腾往往比多加产品更有效。',
}

export function buildAdvice(profile: SkinProfile, log: DayLog): Advice[] {
  const matched = RULES.filter((rule) => rule.when(profile, log)).map(({ when: _when, ...advice }) => advice)
  matched.sort((a, b) => b.priority - a.priority)
  return matched.length > 0 ? matched.slice(0, 3) : [DEFAULT_ADVICE]
}

export function hasMeaningfulLog(log: DayLog): boolean {
  return (
    log.diet.length > 0 ||
    log.feel.length > 0 ||
    log.skincare.length > 0 ||
    log.exercise ||
    log.note.trim().length > 0
  )
}
