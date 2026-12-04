import { useRef, useState } from 'react'
import type { DayLog, SkinDiagnosis, SkinProfile } from '../types'
import { loadLatestDiagnosis, loadLLMConfig, saveDiagnosisForDate } from '../lib/storage'
import { hasLLMConfig } from '../lib/llm'
import { askVision, compressImage, diagnosisToFeel, mockDiagnosis, visionErrorText } from '../lib/vision'
import { analyzeSkinPhoto, itaLabel, type ImageQuality, type SkinAnalysis } from '../lib/skinmetrics'
import { todayKey } from '../lib/date'
import { scoreDiagnosis, isReferenceShooting, scoreLabel } from '../lib/trend'

function formatDetectedAt(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes(),
  ).padStart(2, '0')}`
}

export function SkinCheck({
  profile,
  log,
  onChange,
}: {
  profile: SkinProfile
  log: DayLog
  onChange: (patch: Partial<DayLog>) => void
}) {
  const [diagnosis, setDiagnosis] = useState<SkinDiagnosis | null>(() => loadLatestDiagnosis())
  const [preview, setPreview] = useState<string | null>(null)
  const [analyzing, setAnalyzing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // 拍摄质量校验结果：blockers 非空时必须重拍，warnings 只在结果页提示。
  const [quality, setQuality] = useState<ImageQuality | null>(null)
  // 模型看出来的拍摄条件问题（例如戴眼镜），命中后同样走重拍页。
  const [blockNote, setBlockNote] = useState<string | null>(null)
  const cameraInput = useRef<HTMLInputElement>(null)
  const galleryInput = useRef<HTMLInputElement>(null)

  const syncToLog = (next: SkinDiagnosis) => {
    const added = diagnosisToFeel(next.issues)
    if (added.length === 0) return
    const merged = Array.from(new Set([...(log.feel ?? []), ...added]))
    onChange({ feel: merged })
  }

  const handleFile = async (file: File | undefined) => {
    if (!file || analyzing) return
    setError(null)
    let dataUrl: string
    try {
      dataUrl = await compressImage(file)
    } catch {
      setError('图片读取失败，换一张试试')
      return
    }
    setPreview(dataUrl)
    setAnalyzing(true)
    setQuality(null)
    setBlockNote(null)

    // 先做人脸检测 → 裁剪 → 本地指标 → 拍摄质量校验；不合格就停下让用户重拍。
    let analysis: SkinAnalysis
    try {
      analysis = await analyzeSkinPhoto(dataUrl)
    } catch {
      setError('这张图片分析失败，换一张再试')
      setAnalyzing(false)
      return
    }
    if (!analysis.quality.ok) {
      setQuality(analysis.quality)
      setAnalyzing(false)
      return
    }
    const metrics = analysis.metrics

    const config = loadLLMConfig()
    let next: SkinDiagnosis | null = null

    if (hasLLMConfig(config)) {
      const result = await askVision({ image: dataUrl, profile, config, metrics: metrics ?? undefined })
      if (result.ok) {
        next = result.diagnosis
      } else {
        setError(visionErrorText(result))
        next = mockDiagnosis()
      }
    } else {
      // 没配置 Key 时给一份写好的示例，让用户先看到效果。
      await new Promise((resolve) => setTimeout(resolve, 900))
      next = mockDiagnosis()
    }

    const final: SkinDiagnosis = metrics ? { ...next, metrics } : next

    // 戴着眼镜时镜片反光和遮挡会让指标整体失真，直接要求摘掉重拍，不出分。
    if (final.shooting?.glasses) {
      setBlockNote('照片里戴着眼镜，镜片反光和遮挡会影响判断，摘下眼镜再拍一张')
      setQuality(analysis.quality)
      setAnalyzing(false)
      return
    }

    saveDiagnosisForDate(todayKey(), final)
    setDiagnosis(final)
    setQuality(analysis.quality)
    syncToLog(final)
    setAnalyzing(false)
  }

  const reset = () => {
    setPreview(null)
    setError(null)
    setDiagnosis(null)
    setQuality(null)
    setBlockNote(null)
  }

  // 点「重新检测」直接弹出文件选择，一步到位，不用先回到上传页。
  const triggerUpload = () => {
    reset()
    galleryInput.current?.click()
  }

  const noKey = !hasLLMConfig(loadLLMConfig())
  // 非自然光下分数只当参考：数值已由 scoreDiagnosis 封顶，这里同步改文案。
  const referenceLight = diagnosis ? isReferenceShooting(diagnosis) : false

  return (
    <div className="skincheck-page">
      <header className="skincheck-head">
        <p className="eyebrow">小肤 · 皮肤诊断</p>
        <h1>拍一张，看看今天的皮肤</h1>
        <p className="skincheck-sub">在自然光下拍一张正脸，尽量清楚。结果会同步到今天的记录里。</p>
      </header>

      {noKey && (
        <p className="skincheck-banner">
          未配置 API Key，这里展示示例结果。在今日页右上角设置里填入支持看图的模型 Key（如 gpt-4o、豆包视觉），就能真实分析你的照片。
        </p>
      )}

      {analyzing && preview ? (
        <div className="scan-stage">
          <div className="scan-frame">
            <img src={preview} alt="正在分析的皮肤照片" />
            <div className="scan-overlay">
              <span className="scan-line" />
            </div>
          </div>
          <p className="scan-text">小肤正在看你的皮肤…</p>
        </div>
      ) : quality && (quality.blockers.length > 0 || blockNote) && preview ? (
        <div className="quality-stage">
          <div className="quality-preview">
            <img src={preview} alt="没有通过质量校验的照片" />
          </div>
          <p className="quality-title">这张照片不太适合测肤</p>
          <ul className="quality-list">
            {[...(blockNote ? [blockNote] : []), ...quality.blockers, ...quality.warnings].map(
              (item) => (
                <li key={item}>{item}</li>
              ),
            )}
          </ul>
          <p className="quality-hint">换个地方、正对镜头再拍一张，指标会更稳。</p>
          <button type="button" className="primary-btn" onClick={triggerUpload}>
            重新拍一张
          </button>
        </div>
      ) : diagnosis ? (
        <div className="result-stage">
          {preview && (
            <div className="result-preview">
              <img src={preview} alt="本次检测的皮肤照片" />
            </div>
          )}

          <div className="result-summary">
            <div className="result-score">
              <span className="result-score-num">{scoreDiagnosis(diagnosis)}</span>
              <span className="result-score-label">
                {scoreLabel(scoreDiagnosis(diagnosis))} ·{' '}
                {referenceLight ? '参考分（非自然光）' : '本次测肤得分'}
              </span>
            </div>
            <p className="result-summary-text">{diagnosis.summary}</p>
            <p className="result-meta">检测于 {formatDetectedAt(diagnosis.detectedAt)}</p>
            {referenceLight && (
              <p className="quality-note">
                当前不是自然光，肤色和泛红会整体偏移，分数最高按 85 分计，只适合看趋势。建议明天在窗边自然光下再测一次。
              </p>
            )}
          </div>

          {diagnosis.metrics && (
            <div className="result-metrics">
              <div className="result-metric">
                <span className="result-metric-value">{diagnosis.metrics.ita}°</span>
                <span className="result-metric-label">ITA° · {itaLabel(diagnosis.metrics.ita)}</span>
              </div>
              <div className="result-metric">
                <span className="result-metric-value">{diagnosis.metrics.redness}</span>
                <span className="result-metric-label">泛红 a*</span>
              </div>
              <div className="result-metric">
                <span className="result-metric-value">{diagnosis.metrics.shine}%</span>
                <span className="result-metric-label">油光占比</span>
              </div>
            </div>
          )}

          {quality && quality.warnings.length > 0 && (
            <p className="quality-note">拍摄提示：{quality.warnings.join('；')}</p>
          )}

          {diagnosis.issues.length > 0 ? (
            <ul className="issue-list">
              {diagnosis.issues.map((issue) => (
                <li className="issue-card" key={`${issue.id}-${issue.severity}`}>
                  <div className="issue-top">
                    <span className="issue-name">{issue.name}</span>
                    <span className={`severity severity-${issue.severity}`}>{issue.severity}</span>
                  </div>
                  {issue.note && <p className="issue-note">{issue.note}</p>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-issues">这次没有看出明显问题，继续保持现在的节奏就好。</p>
          )}

          <div className="result-suggestion">
            <p className="suggestion-label">小肤的建议</p>
            <p className="suggestion-text">{diagnosis.suggestion}</p>
          </div>

          {error && <p className="scan-error">{error}</p>}

          <p className="synced-hint">检测结果已同步到今天的记录，今日页的建议会参考它。</p>

          <div className="result-redetect">
            <button type="button" className="ghost-btn" onClick={triggerUpload}>
              换一张照片
            </button>
          </div>

          <div className="skincheck-actions">
            <button type="button" className="primary-btn" onClick={triggerUpload}>
              重新检测
            </button>
          </div>
        </div>
      ) : (
        <div className="upload-stage">
          {error && <p className="scan-error">{error}</p>}
          <label className="upload-card" htmlFor="skincheck-gallery">
            <span className="upload-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="5" width="18" height="14" rx="3" />
                <circle cx="9" cy="11" r="2" />
                <path d="m21 17-5-5-9 9" />
              </svg>
            </span>
            <span className="upload-title">从相册选一张</span>
            <span className="upload-hint">jpg / png，越清楚越准</span>
            <input
              ref={galleryInput}
              id="skincheck-gallery"
              type="file"
              accept="image/*"
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                void handleFile(file)
              }}
            />
          </label>

          <label className="upload-card" htmlFor="skincheck-camera">
            <span className="upload-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 8h3l2-2h6l2 2h3v11H4z" />
                <circle cx="12" cy="13" r="3.5" />
              </svg>
            </span>
            <span className="upload-title">拍一张</span>
            <span className="upload-hint">正脸、自然光、别开美颜</span>
            <input
              ref={cameraInput}
              id="skincheck-camera"
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                void handleFile(file)
              }}
            />
          </label>
        </div>
      )}

      <p className="privacy-note">
        人脸检测和客观指标都在你的浏览器本地计算；图片只发送到你配置的模型用于本次分析，不会保存在本机或服务器上。
      </p>
    </div>
  )
}
