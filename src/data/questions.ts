import type { Concern, SkinScores } from '../types'

export interface QuizOption {
  label: string
  desc?: string
  delta: Partial<SkinScores>
  zones?: { tZoneOil?: number; cheekOil?: number }
  concern?: Concern
}

export interface QuizQuestion {
  id: string
  title: string
  hint?: string
  options: QuizOption[]
}

export const QUESTIONS: QuizQuestion[] = [
  {
    id: 'after-wash',
    title: '洗完脸 30 分钟，什么都不涂，全脸和两颊分别是什么感觉？',
    hint: 'T 区指额头和鼻子；请选最接近日常状态的一项',
    options: [
      {
        label: '全脸紧绷，甚至起皮',
        desc: 'T 区和两颊都偏干',
        delta: { oil: -16, hydration: -20, tolerance: -6 },
        zones: { tZoneOil: -20, cheekOil: -18 },
      },
      {
        label: 'T 区还可以，两颊明显紧绷',
        desc: '额头鼻子不干，两颊容易起皮',
        delta: { oil: -2, hydration: -14, tolerance: -3 },
        zones: { tZoneOil: 12, cheekOil: -14 },
      },
      {
        label: '不油也不干，挺舒服',
        delta: { hydration: 8 },
        zones: {},
      },
      {
        label: 'T 区开始泛油，两颊不油不干',
        delta: { oil: 10 },
        zones: { tZoneOil: 20 },
      },
      {
        label: 'T 区和两颊都泛油',
        desc: '全脸都有油光，不只是鼻子',
        delta: { oil: 22, hydration: -4 },
        zones: { tZoneOil: 24, cheekOil: 26 },
      },
    ],
  },
  {
    id: 'midday-shine',
    title: '到了中午，T 区和两颊的油光更接近哪一种？',
    options: [
      {
        label: 'T 区明显油，两颊也有油光',
        delta: { oil: 18 },
        zones: { tZoneOil: 18, cheekOil: 22 },
      },
      {
        label: '只有 T 区明显油，两颊不油',
        delta: { oil: 9, hydration: -2 },
        zones: { tZoneOil: 18, cheekOil: -4 },
      },
      {
        label: '全脸只有一点轻微油光',
        delta: { oil: 3 },
        zones: { tZoneOil: 5, cheekOil: 3 },
      },
      {
        label: '基本不油，两颊还觉得干',
        delta: { oil: -12, hydration: -10 },
        zones: { tZoneOil: -12, cheekOil: -14 },
      },
    ],
  },
  {
    id: 'pores',
    title: '毛孔、黑头和起皮的情况更接近哪一种？',
    options: [
      {
        label: '主要是 T 区毛孔明显、有黑头',
        delta: { oil: 6, acne: 6 },
        zones: { tZoneOil: 8 },
      },
      {
        label: '全脸毛孔都比较明显',
        delta: { oil: 12, acne: 4 },
        zones: { tZoneOil: 10, cheekOil: 12 },
      },
      {
        label: '两颊容易干燥起皮',
        delta: { oil: -6, hydration: -10 },
        zones: { tZoneOil: -4, cheekOil: -8 },
      },
      {
        label: '毛孔较细，也没有明显起皮',
        delta: { hydration: 4, tolerance: 2 },
        zones: { tZoneOil: -4, cheekOil: -4 },
      },
    ],
  },
  {
    id: 'sensitivity',
    title: '换季或用新产品时，皮肤容易泛红刺痛吗？',
    options: [
      { label: '经常泛红刺痛，换护肤品容易不耐受', delta: { sensitivity: 38, tolerance: -22 } },
      { label: '换季或受刺激时偶尔会', delta: { sensitivity: 18, tolerance: -10 } },
      { label: '很少，基本没感觉', delta: { sensitivity: -8, tolerance: 8 } },
    ],
  },
  {
    id: 'breakouts',
    title: '长痘或者闭口的频率是？',
    options: [
      { label: '几乎每周都有', delta: { acne: 22, sensitivity: 8 } },
      { label: '偶尔冒一两颗', delta: { acne: 10, sensitivity: 2 } },
      { label: '基本不长', delta: { acne: -6 } },
    ],
  },
  {
    id: 'dullness',
    title: '肤色和痘印的状态更接近？',
    options: [
      { label: '容易暗沉，痘印很久不退', delta: { dullness: 20 } },
      { label: '有一点暗沉或痘印', delta: { dullness: 10 } },
      { label: '比较透亮均匀', delta: { dullness: -6 } },
    ],
  },
  {
    id: 'cleansing',
    title: '你平时怎么洗脸？',
    options: [
      { label: '早晚都用清洁力很强的洗面奶', delta: { tolerance: -10, hydration: -8 } },
      { label: '早上清水，晚上用洗面奶', delta: { tolerance: 4 } },
      { label: '一天洗三次以上', delta: { tolerance: -16, hydration: -8 } },
    ],
  },
  {
    id: 'sunscreen',
    title: '防晒的习惯是？',
    options: [
      { label: '几乎每天都涂', delta: { tolerance: 4, dullness: -6 } },
      { label: '太阳大的时候才涂', delta: { dullness: 6 } },
      { label: '基本不涂', delta: { dullness: 10 } },
    ],
  },
  {
    id: 'sleep',
    title: '最近一个月，几点睡比较多？',
    options: [
      { label: '经常 12 点以后', delta: { dullness: 10, hydration: -6, tolerance: -4 } },
      { label: '偶尔超过 12 点', delta: { dullness: 4 } },
      { label: '基本 11 点前睡', delta: { dullness: -4 } },
    ],
  },
  {
    id: 'diet',
    title: '平时饮食更接近哪一种？',
    hint: '选最常出现的那一类就好',
    options: [
      { label: '无辣不欢，爱吃油炸', delta: { oil: 8, acne: 8 } },
      { label: '甜食和奶茶离不开', delta: { acne: 8, dullness: 8 } },
      { label: '比较清淡，蔬菜多', delta: { oil: -2, hydration: 2 } },
    ],
  },
  {
    id: 'concern',
    title: '现在最想改善的是哪个问题？',
    hint: '只能选一个，后面的建议会优先围绕它',
    options: [
      { label: '痘痘和闭口', delta: {}, concern: 'acne' },
      { label: '泛红和敏感', delta: {}, concern: 'redness' },
      { label: '暗沉和肤色不均', delta: {}, concern: 'dullness' },
      { label: '干燥起皮', delta: {}, concern: 'dryness' },
      { label: '细纹和初老', delta: {}, concern: 'aging' },
    ],
  },
  {
    id: 'age',
    title: '方便说下年龄区间吗？',
    hint: '只用来调整建议的优先级',
    options: [
      { label: '18 岁以下', delta: {} },
      { label: '18–22 岁', delta: {} },
      { label: '23–26 岁', delta: {} },
      { label: '27 岁以上', delta: { dullness: 4, hydration: -2 } },
    ],
  },
]
