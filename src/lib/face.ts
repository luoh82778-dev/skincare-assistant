import type { FaceDetector } from '@mediapipe/tasks-vision'

// 用 MediaPipe 的人脸检测拿到脸部区域，测肤指标只在脸附近算，避免头发、背景干扰。
// WASM 和模型都放在 public 目录，随项目一起部署，不依赖外部 CDN。

export interface FaceBox {
  x: number
  y: number
  width: number
  height: number
  score: number
}

let detectorPromise: Promise<FaceDetector> | null = null

function assetUrl(path: string): string {
  // 相对页面地址解析，部署在子路径下也能找到资源。
  return new URL(path, document.baseURI).href
}

async function createDetector(): Promise<FaceDetector> {
  const { FaceDetector, FilesetResolver } = await import('@mediapipe/tasks-vision')
  // forVisionTasks 会自己补上 /vision_wasm_internal.js，这里不要带结尾斜杠。
  const fileset = await FilesetResolver.forVisionTasks(assetUrl('mediapipe/wasm'))
  const common = {
    runningMode: 'IMAGE' as const,
    minDetectionConfidence: 0.5,
  }
  const modelPath = assetUrl('mediapipe/blaze_face_short_range.tflite')
  try {
    return await FaceDetector.createFromOptions(fileset, {
      ...common,
      baseOptions: { modelAssetPath: modelPath, delegate: 'GPU' },
    })
  } catch {
    // 有些设备不支持 GPU delegate，退回 CPU 一样能跑。
    return FaceDetector.createFromOptions(fileset, {
      ...common,
      baseOptions: { modelAssetPath: modelPath, delegate: 'CPU' },
    })
  }
}

function getDetector(): Promise<FaceDetector> {
  if (!detectorPromise) {
    detectorPromise = createDetector().catch((error) => {
      detectorPromise = null
      throw error
    })
  }
  return detectorPromise
}

export interface FaceDetection {
  // supported=false 表示检测器没加载起来（例如 WASM 被拦截），此时应退回中心区域而不是要求重拍。
  supported: boolean
  box: FaceBox | null
}

export async function detectFace(image: HTMLImageElement): Promise<FaceDetection> {
  try {
    const detector = await getDetector()
    const result = detector.detect(image)
    const detection = result.detections?.[0]
    if (!detection || !detection.boundingBox) return { supported: true, box: null }
    const box = detection.boundingBox
    if (box.width <= 0 || box.height <= 0) return { supported: true, box: null }
    return {
      supported: true,
      box: {
        x: box.originX,
        y: box.originY,
        width: box.width,
        height: box.height,
        score: detection.categories?.[0]?.score ?? 0,
      },
    }
  } catch {
    return { supported: false, box: null }
  }
}
