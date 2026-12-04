// 浏览器语音识别（Web Speech API）的轻封装。
// Chrome / Edge 支持；不支持时返回 null，由调用方提示改用打字。
// 识别结果按「已确认的最终文本 + 当前临时文本」拼好再回调，调用方直接塞进输入框即可。

type SpeechCtor = new () => SpeechRecognitionLike

interface SpeechRecognitionAlternativeLike {
  transcript: string
}

interface SpeechRecognitionResultLike {
  isFinal: boolean
  0: SpeechRecognitionAlternativeLike
  length: number
}

interface SpeechRecognitionEventLike {
  resultIndex: number
  results: {
    length: number
    [index: number]: SpeechRecognitionResultLike
  }
}

interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  start(): void
  stop(): void
  abort(): void
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: ((event: { error?: string }) => void) | null
  onend: (() => void) | null
}

export interface SpeechController {
  stop(): void
}

function getCtor(): SpeechCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: SpeechCtor
    webkitSpeechRecognition?: SpeechCtor
  }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export function isSpeechSupported(): boolean {
  return getCtor() !== null
}

const ERROR_TEXT: Record<string, string> = {
  'not-allowed': '没有麦克风权限，请在浏览器设置里允许后重试',
  'service-not-allowed': '浏览器禁止了语音识别，请检查站点权限',
  'audio-capture': '没有找到可用的麦克风',
  network: '语音识别服务连不上，可以直接打字，或换个网络再试',
}

// 开始一次识别会话。返回 null 表示浏览器不支持。
export function startSpeech(handlers: {
  onText: (text: string, isFinal: boolean) => void
  onError: (message: string) => void
  onEnd: () => void
}): SpeechController | null {
  const Ctor = getCtor()
  if (!Ctor) return null

  const recognition = new Ctor()
  recognition.lang = 'zh-CN'
  recognition.continuous = true
  recognition.interimResults = true

  let finalText = ''

  recognition.onresult = (event) => {
    let interim = ''
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i]
      if (result.isFinal) finalText += result[0].transcript
      else interim += result[0].transcript
    }
    handlers.onText(finalText + interim, interim.length === 0)
  }

  recognition.onerror = (event) => {
    const code = event.error ?? ''
    // 用户自己点停止时也会走 abort，不当作错误提示。
    if (code === 'aborted') return
    handlers.onError(ERROR_TEXT[code] ?? `语音识别出错（${code || '未知原因'}），可以直接打字`)
  }

  recognition.onend = () => {
    handlers.onEnd()
  }

  try {
    recognition.start()
  } catch {
    handlers.onError('语音识别启动失败，请稍后重试')
    return null
  }

  return {
    stop: () => recognition.stop(),
  }
}
