const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

export function todayKey(date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function keyToDate(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function lastNDays(n: number, base = new Date()): string[] {
  const keys: string[] = []
  for (let i = n - 1; i >= 0; i -= 1) {
    const d = new Date(base)
    d.setDate(base.getDate() - i)
    keys.push(todayKey(d))
  }
  return keys
}

export function formatCN(date = new Date()): string {
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`
}

export function weekdayCN(date = new Date()): string {
  return WEEKDAYS[date.getDay()]
}

export function shortWeekday(key: string): string {
  return '日一二三四五六'[keyToDate(key).getDay()]
}

export function greetingByHour(hour: number): string {
  if (hour < 6) return '夜深了'
  if (hour < 11) return '早上好'
  if (hour < 14) return '中午好'
  if (hour < 18) return '下午好'
  return '晚上好'
}
