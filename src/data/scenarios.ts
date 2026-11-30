import type { SceneId } from '../types'

export interface Scenario {
  id: SceneId
  label: string
  desc: string
  userText: string
}

export const SCENARIOS: Scenario[] = [
  {
    id: 'hotpot',
    label: '火锅 + 奶茶',
    desc: '重口又高糖',
    userText: '刚和朋友吃了火锅，还喝了一杯奶茶',
  },
  {
    id: 'late-night',
    label: '熬夜到 2 点',
    desc: '睡不够的第二天',
    userText: '昨晚熬夜到 2 点，今天脸有点暗沉',
  },
  {
    id: 'workout',
    label: '运动出了一身汗',
    desc: '汗和油闷在脸上',
    userText: '今天去跑步出了一身汗',
  },
  {
    id: 'redness',
    label: '换季泛红刺痛',
    desc: '屏障不太稳',
    userText: '换季了，脸上有点泛红刺痛',
  },
]
