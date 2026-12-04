// 录音：用 MediaRecorder 把麦克风音频收成 data URL，交给后端做语音转写。
// 浏览器不支持语音识别（Web Speech API）时走这条路径，需要安全上下文（localhost / HTTPS）。
export interface RecordingSession {
  stop: () => Promise<string>
}

const MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
]

function pickMime(): string {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return ''
  return MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type)) ?? ''
}

// 失败时抛出的错误码：insecure（非 https/localhost）、not-allowed、no-device、unknown。
export async function startRecording(): Promise<RecordingSession> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('insecure')

  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  } catch (error) {
    const name = error instanceof DOMException ? error.name : ''
    if (name === 'NotAllowedError' || name === 'SecurityError') throw new Error('not-allowed')
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') throw new Error('no-device')
    throw new Error('unknown')
  }

  const mimeType = pickMime()
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
  const chunks: BlobPart[] = []
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data)
  }
  recorder.start()

  let stopped = false
  const stop = () =>
    new Promise<string>((resolve, reject) => {
      if (stopped) {
        reject(new Error('already-stopped'))
        return
      }
      stopped = true
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop())
        const blob = new Blob(chunks, { type: mimeType || 'audio/webm' })
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(new Error('read-failed'))
        reader.readAsDataURL(blob)
      }
      recorder.stop()
    })

  return { stop }
}
