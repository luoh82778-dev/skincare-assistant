import type {
  LLMConfig,
  ShootingCondition,
  ShootingLighting,
  SkinDiagnosis,
  SkinMetrics,
  SkinProfile,
} from '../types'
import { SENSITIVITY_LABEL, SKIN_TYPE_LABEL } from './labels'

// 模型只能从这个清单里选问题，避免它编造诊断维度。
// 覆盖得尽量全，并要求逐个检查，避免只报一两个问题就说皮肤很好。
export const ISSUE_CATALOG: { id: string; name: string; hint: string }[] = [
  { id: 'acne', name: '长痘', hint: '红肿痘、脓头痘' },
  { id: 'closed-comedone', name: '闭口', hint: '不红的小颗粒、摸起来不平滑' },
  { id: 'blackhead', name: '黑头', hint: '鼻头鼻翼的黑色小点' },
  { id: 'pores', name: '毛孔粗大', hint: '鼻翼、两颊毛孔明显' },
  { id: 'oiliness', name: '出油', hint: '额头鼻翼反光泛油' },
  { id: 'dryness', name: '干燥起皮', hint: '起皮、紧绷、干纹' },
  { id: 'redness', name: '泛红', hint: '脸颊鼻翼发红' },
  { id: 'sensitivity', name: '敏感', hint: '泛红刺痛、屏障不稳的表现' },
  { id: 'broken-capillaries', name: '红血丝', hint: '两颊可见细红血丝' },
  { id: 'dullness', name: '暗沉', hint: '肤色发灰、没有光泽' },
  { id: 'uneven-tone', name: '肤色不均', hint: '局部色差明显' },
  { id: 'acne-marks', name: '痘印', hint: '痘消后留下的红印或褐印' },
  { id: 'dark-spots', name: '色斑', hint: '褐色的斑点、晒斑' },
  { id: 'acne-scars', name: '痘坑', hint: '凹陷性疤痕' },
  { id: 'fine-lines', name: '细纹干纹', hint: '眼周、法令处的细纹' },
  { id: 'rough-texture', name: '粗糙颗粒感', hint: '整体摸起来不平滑' },
  { id: 'dark-circles', name: '黑眼圈', hint: '眼周肤色暗' },
  { id: 'eye-bags', name: '眼袋', hint: '眼下浮肿' },
]

const VALID_SEVERITY = new Set(['轻', '中', '重'])

// 诊断问题 → 当天感受(feel) 的映射，让诊断结果能驱动规则建议。
const ISSUE_TO_FEEL: Record<string, string> = {
  acne: 'breakout',
  'closed-comedone': 'breakout',
  blackhead: 'breakout',
  dullness: 'dull',
  'uneven-tone': 'dull',
  'acne-marks': 'dull',
  redness: 'red',
  'broken-capillaries': 'red',
  oiliness: 'oily',
  dryness: 'tight',
}

export function diagnosisToFeel(issues: { id: string }[]): string[] {
  const set = new Set<string>()
  for (const issue of issues) {
    const feel = ISSUE_TO_FEEL[issue.id]
    if (feel) set.add(feel)
  }
  return Array.from(set)
}

export function buildVisionPrompt(profile: SkinProfile, metrics?: SkinMetrics): string {
  const catalog = ISSUE_CATALOG.map(
    (item, index) => `${index + 1}. ${item.id} ${item.name}（${item.hint}）`,
  ).join('\n')
  // 客观指标由本地程序算好，模型只用来解读，不允许自己编数值。
  const metricsBlock = metrics
    ? `
【本地客观指标（已由程序从像素算出，只用于你解读，不要改写或编造数值）】
- ITA° ${metrics.ita}（越大肤色越白）
- 泛红 a* ${metrics.redness}（越大越泛红）
- 油光占比 ${metrics.shine}%（越大越油）
- 纹理强度 ${metrics.texture}/100（越大越粗糙）
请把这些数值当作事实参考来支撑 summary 和 suggestion，但不要在回答里重复罗列数字。
`
    : ''
  return `你是「小肤」的皮肤检测助手。请只看照片里真实可见的皮肤状态，客观、完整地列出问题，不需要安慰用户，也不要为了显得严格而硬找问题。

用户肤质：${SKIN_TYPE_LABEL[profile.skinType]}，${SENSITIVITY_LABEL[profile.sensitivity]}。
${metricsBlock}
【逐项检查下面每一个问题，只有能直接看出来时才列出来】
${catalog}

【严重程度怎么判断】
- 轻：需要凑近看才发现，面积很小
- 中：一眼能看到，但范围有限
- 重：明显且面积较大，或有明显炎症

【要求】
1. 只写照片里看得见的，不要猜测、不要编造，看不清就不要列。
2. 照片可能经过美颜或滤镜：不要因此硬找问题；如果皮肤看起来干净、平整、没有明显瑕疵，issues 就返回空数组。
3. note 写清位置和表现，一句话客观描述，不要做医疗诊断，不要推荐药物或具体品牌。
4. 每个确实能看到的问题都要列，不要漏掉明显的痘痘、泛红、痘印这类问题。
5. 同时判断拍摄条件，写进 shooting：
   - glasses：画面里是否戴着框架眼镜（含墨镜）；拿不准填 false。
   - lighting：natural（窗边/户外等自然光）、indoor（室内白光灯）、warm（明显偏黄偏暖的灯光）、dim（光线偏暗）、strong（强光直射或明显过曝）、unknown（判断不了）。

严格按下面的 JSON 返回，不要加解释、Markdown 代码块或多余文字：
{"issues":[{"id":"acne","name":"长痘","severity":"轻","note":"右脸颊一颗小痘"}],"summary":"整体一句话总结","suggestion":"结合肤质给一条今日建议","shooting":{"glasses":false,"lighting":"natural"}}

如果 issues 为空，summary 写「皮肤状态比较稳定」，suggestion 给保持清洁保湿防晒的建议。`
}

// 把 File 压缩成 jpeg data URL，控制上传体积。maxSide 为最长边像素，quality 为 jpeg 质量。
export function compressImage(file: File, maxSide = 1024, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('image_read_failed'))
    reader.onload = () => {
      const img = new Image()
      img.onload = () => {
        let { width, height } = img
        if (width > maxSide || height > maxSide) {
          const ratio = Math.min(maxSide / width, maxSide / height)
          width = Math.round(width * ratio)
          height = Math.round(height * ratio)
        }
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          reject(new Error('canvas_unavailable'))
          return
        }
        ctx.drawImage(img, 0, 0, width, height)
        resolve(canvas.toDataURL('image/jpeg', quality))
      }
      img.onerror = () => reject(new Error('image_load_failed'))
      img.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  })
}

function extractJson(text: string): string | null {
  const cleaned = text
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim()
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start < 0 || end < start) return null
  return cleaned.slice(start, end + 1)
}

export function parseDiagnosis(text: string): SkinDiagnosis | null {
  const jsonText = extractJson(text)
  if (!jsonText) return null
  let data: unknown
  try {
    data = JSON.parse(jsonText)
  } catch {
    return null
  }
  if (typeof data !== 'object' || data === null) return null
  const obj = data as Record<string, unknown>
  const issuesRaw = Array.isArray(obj.issues) ? obj.issues : []
  const issues = issuesRaw
    .map((item) => {
      if (typeof item !== 'object' || item === null) return null
      const it = item as Record<string, unknown>
      const id = String(it.id ?? '')
      const name = String(it.name ?? '')
      const severity = String(it.severity ?? '')
      const note = String(it.note ?? '')
      if (!id || !VALID_SEVERITY.has(severity)) return null
      return { id, name: name || id, severity: severity as '轻' | '中' | '重', note }
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)

  const summary = String(obj.summary ?? '').trim() || '已完成检测'
  const suggestion = String(obj.suggestion ?? '').trim() || '保持温和清洁、保湿和防晒。'
  const shooting = parseShooting(obj.shooting)
  return {
    issues,
    summary,
    suggestion,
    detectedAt: new Date().toISOString(),
    ...(shooting ? { shooting } : {}),
  }
}

const LIGHTINGS: ShootingLighting[] = ['natural', 'indoor', 'warm', 'dim', 'strong', 'unknown']

// 模型偶尔会把 shooting 写错或省略，这里统一兜底成 unknown，不猜条件。
function parseShooting(value: unknown): ShootingCondition | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const raw = value as Record<string, unknown>
  const lightingRaw = String(raw.lighting ?? 'unknown')
  const lighting = LIGHTINGS.includes(lightingRaw as ShootingLighting)
    ? (lightingRaw as ShootingLighting)
    : 'unknown'
  return { glasses: raw.glasses === true, lighting }
}

export function mockDiagnosis(): SkinDiagnosis {
  return {
    issues: [
      { id: 'dullness', name: '暗沉', severity: '中', note: 'T 区和下巴肤色不均，看起来没气色。' },
      { id: 'closed-comedone', name: '闭口', severity: '轻', note: '额头和鼻翼有少量小颗粒。' },
      { id: 'oiliness', name: '出油', severity: '中', note: '鼻尖和额头泛油光。' },
    ],
    summary: '整体屏障还算稳，主要是暗沉和轻微闭口，没有明显炎症痘。',
    suggestion: '今晚温和清洁后重点保湿，先停刷酸；明早出门把防晒涂够，暗沉会淡得快一些。',
    detectedAt: new Date().toISOString(),
  }
}

export type VisionFailure = {
  ok: false
  code: 'timeout' | 'network' | 'upstream' | 'empty' | 'parse'
  status?: number
  detail?: string
}

export type VisionOutcome = { ok: true; diagnosis: SkinDiagnosis } | VisionFailure

// 把失败原因翻译成用户能照着排查的一句话，不再只给「分析失败」。
export function visionErrorText(failure: VisionFailure): string {
  if (failure.code === 'timeout') {
    return '分析超时了，模型响应太慢。换一个更快的看图模型再试。'
  }
  if (failure.code === 'network') {
    return '连不上你填的接口地址。检查 AI 设置里的 baseUrl，例如 https://api.openai.com/v1。'
  }
  if (failure.code === 'upstream') {
    if (failure.status === 413) return '照片太大被服务端拒绝，换一张小一点的 jpg/png 再试。'
    const status = failure.status ? `（${failure.status}）` : ''
    return `接口返回错误${status}：${failure.detail || '可能是 Key 无效、模型名不对，或这个模型不支持图片输入。'}`
  }
  if (failure.code === 'empty') {
    return '模型没有返回内容，多半是这个模型不支持图片输入，或返回被截断。换一个看图模型再试。'
  }
  return `模型返回的不是要求的 JSON 格式，换成 gpt-4o 这类看图且听话的模型会更稳。${
    failure.detail ? `（返回片段：${failure.detail}）` : ''
  }`
}

export async function askVision(params: {
  image: string
  profile: SkinProfile
  config: LLMConfig
  metrics?: SkinMetrics
}): Promise<VisionOutcome> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 28000)
  try {
    const response = await fetch('/api/vision', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: buildVisionPrompt(params.profile, params.metrics),
        image: params.image,
        config: {
          baseUrl: params.config.baseUrl.trim().replace(/\/+$/, ''),
          model: params.config.model.trim(),
          apiKey: params.config.apiKey.trim(),
        },
      }),
      signal: controller.signal,
    })
    if (!response.ok) {
      let body: { error?: string; status?: number; detail?: string } = {}
      try {
        body = (await response.json()) as typeof body
      } catch {
        // 非 JSON 响应时保留 HTTP 状态即可。
      }
      return {
        ok: false,
        code: 'upstream',
        status: body.status ?? response.status,
        detail: body.detail ?? body.error,
      }
    }
    const data = (await response.json()) as { text?: string }
    if (typeof data.text !== 'string' || !data.text.trim()) {
      return { ok: false, code: 'empty' }
    }
    const diagnosis = parseDiagnosis(data.text)
    if (!diagnosis) {
      return { ok: false, code: 'parse', detail: data.text.trim().slice(0, 80) }
    }
    return { ok: true, diagnosis }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return { ok: false, code: 'timeout' }
    }
    return { ok: false, code: 'network' }
  } finally {
    window.clearTimeout(timer)
  }
}
