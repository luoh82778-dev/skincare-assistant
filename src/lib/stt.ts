import type { STTConfig } from '../types'

export type STTResult =
  | { ok: true; text: string }
  | { ok: false; error: 'timeout' | 'network' | 'upstream' | 'empty' }

export function hasSTTConfig(config: STTConfig | undefined | null): config is STTConfig {
  return Boolean(config && config.baseUrl.trim() && config.model.trim() && config.apiKey.trim())
}

// 把录音 data URL 交给后端，由后端转发到 OpenAI 兼容的 /audio/transcriptions。
export async function transcribeAudio(
  audio: string,
  config: STTConfig,
  timeout = 40000,
): Promise<STTResult> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeout)
  try {
    const response = await fetch('/api/stt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        audio,
        config: {
          baseUrl: config.baseUrl.trim().replace(/\/+$/, ''),
          model: config.model.trim(),
          apiKey: config.apiKey.trim(),
        },
      }),
      signal: controller.signal,
    })
    if (!response.ok) return { ok: false, error: 'upstream' }
    const data = (await response.json()) as { text?: string }
    const text = typeof data.text === 'string' ? data.text.trim() : ''
    return text ? { ok: true, text } : { ok: false, error: 'empty' }
  } catch (error) {
    return { ok: false, error: error instanceof DOMException ? 'timeout' : 'network' }
  } finally {
    window.clearTimeout(timer)
  }
}

export function sttErrorText(error: 'timeout' | 'network' | 'upstream' | 'empty'): string {
  if (error === 'timeout') return '语音转写超时了，再说一次试试'
  if (error === 'network') return '连不上转写服务，检查网络或接口地址'
  if (error === 'empty') return '没听清，再说一次试试'
  return '转写服务返回失败，检查转录模型和 Key 是否正确'
}
