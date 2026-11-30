import type { DayLog, SkinProfile } from '../types'
import { lastNDays } from './date'

export const DEMO_PROFILE: SkinProfile = {
  skinType: 'combo-oily',
  sensitivity: 'mid',
  concerns: ['acne', 'dullness'],
  scores: {
    oil: 76,
    hydration: 52,
    sensitivity: 48,
    acne: 62,
    dullness: 56,
    tolerance: 46,
  },
  createdAt: new Date().toISOString(),
}

export function buildDemoLogs(): Record<string, DayLog> {
  const days = lastNDays(5).slice(0, 4)
  const templates: Omit<DayLog, 'date'>[] = [
    {
      diet: ['light', 'veggie'],
      mood: ['happy'],
      sleepHours: 7,
      exercise: true,
      exerciseMinutes: 40,
      skincare: ['cleanse', 'moisturize', 'sunscreen'],
      feel: ['stable'],
      note: '',
    },
    {
      diet: ['bbq', 'alcohol'],
      mood: ['stressed'],
      sleepHours: 6.5,
      exercise: false,
      exerciseMinutes: 0,
      skincare: ['cleanse', 'moisturize'],
      feel: ['oily'],
      note: '',
    },
    {
      diet: ['milktea', 'sweet'],
      mood: ['low'],
      sleepHours: 6,
      exercise: false,
      exerciseMinutes: 0,
      skincare: ['cleanse', 'moisturize', 'mask'],
      feel: ['breakout'],
      note: '',
    },
    {
      diet: ['hotpot', 'spicy'],
      mood: ['stressed', 'low'],
      sleepHours: 6,
      exercise: false,
      exerciseMinutes: 0,
      skincare: ['cleanse', 'moisturize', 'acid'],
      feel: ['oily', 'red'],
      note: '',
    },
  ]

  const logs: Record<string, DayLog> = {}
  days.forEach((date, index) => {
    logs[date] = { ...templates[index], date }
  })
  return logs
}
