import type { SkinMetrics } from '../types'
import { detectFace, type FaceBox } from './face'

// 本地图像分析：人脸检测 → 裁剪脸附近区域 → 在 CIELAB 里算客观指标 + 拍摄质量校验。
// 全程在浏览器完成，不上传原图，也不让大模型估数值，模型只负责解读。

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('image_load_failed'))
    img.src = src
  })
}

function srgbToLinear(channel: number): number {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

// 白点 D65
const XN = 0.95047
const YN = 1
const ZN = 1.08883

function labF(t: number): number {
  return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116
}

function rgbToLab(r: number, g: number, b: number): { l: number; a: number; b: number } {
  const rl = srgbToLinear(r)
  const gl = srgbToLinear(g)
  const bl = srgbToLinear(b)
  const x = (0.4124 * rl + 0.3576 * gl + 0.1805 * bl) / XN
  const y = (0.2126 * rl + 0.7152 * gl + 0.0722 * bl) / YN
  const z = (0.0193 * rl + 0.1192 * gl + 0.9505 * bl) / ZN
  const fx = labF(x)
  const fy = labF(y)
  const fz = labF(z)
  return { l: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) }
}

// ITA°：肤色深浅角，值越大皮肤越白。
export function itaFromLab(l: number, b: number): number {
  // b* 可能接近 0，给一个下限避免除零导致角度异常。
  const safeB = Math.abs(b) < 0.5 ? (b < 0 ? -0.5 : 0.5) : b
  return (Math.atan((l - 50) / safeB) * 180) / Math.PI
}

export function itaLabel(ita: number): string {
  if (ita > 55) return '很白'
  if (ita > 41) return '偏白'
  if (ita > 28) return '自然'
  if (ita > 10) return '偏深'
  if (ita > -30) return '较深'
  return '深'
}

export interface ImageQuality {
  brightness: number
  sharpness: number
  faceRatio: number
  blockiness: number
  // 必须重拍才能继续：没人脸、太暗、太糊、像素化、皮肤像素不足。
  blockers: string[]
  // 不阻断，只提醒：脸偏小、略暗、清晰度一般。
  warnings: string[]
  ok: boolean
}

export interface SkinAnalysis {
  metrics: SkinMetrics | null
  faceBox: FaceBox | null
  quality: ImageQuality
}

const MAX_SIDE = 480

interface Rect {
  x: number
  y: number
  width: number
  height: number
}

// 把脸部框向外扩一圈，带上额头、两颊和下巴，指标更能代表整张脸。
function expandedFaceRect(face: FaceBox, w: number, h: number, scale: number): Rect {
  const padX = face.width * 0.18
  const padY = face.height * 0.18
  const left = Math.max(0, face.x - padX)
  const top = Math.max(0, face.y - padY)
  const right = Math.min(w, face.x + face.width + padX)
  const bottom = Math.min(h, face.y + face.height + padY)
  return {
    x: left * scale,
    y: top * scale,
    width: (right - left) * scale,
    height: (bottom - top) * scale,
  }
}

// 没人脸时的兜底：取画面中间区域，同时质量校验会给出「没检测到人脸」的提示。
function centerRect(w: number, h: number, scale: number): Rect {
  return {
    x: w * 0.25 * scale,
    y: h * 0.15 * scale,
    width: w * 0.5 * scale,
    height: h * 0.6 * scale,
  }
}

// 马赛克 / 像素化检测：真实皮肤纹理是随机分布的，马赛克则在固定周期上重复出现。
// 对梯度剖面做周期扫描（3.5~30px，0.25px 步长），取最强周期成分占总梯度的比例。
// 不能只试 6/8/10/12/16 这类整数块尺寸：图片缩放后马赛克周期常是非整数（如 7.25px），
// 且相位不一定和坐标轴对齐，固定块尺寸会整体漏检。
function profilePeriodicity(profile: Float64Array, from: number, to: number): number {
  let sum = 0
  for (let i = from; i < to; i += 1) sum += profile[i]
  if (sum < 1) return 0

  let best = 0
  for (let period = 3.5; period <= 30; period += 0.25) {
    const step = (2 * Math.PI) / period
    const cd = Math.cos(step)
    const sd = Math.sin(step)
    // 用复数旋转累乘代替逐点三角函数，等价于对 e^{-i·step·i} 做 DFT。
    let c = Math.cos(-step * from)
    let s = Math.sin(-step * from)
    let re = 0
    let im = 0
    for (let i = from; i < to; i += 1) {
      re += profile[i] * c
      im += profile[i] * s
      const nc = c * cd + s * sd
      s = s * cd - c * sd
      c = nc
    }
    const ratio = (2 * Math.sqrt(re * re + im * im)) / sum
    if (ratio > best) best = ratio
  }
  return best
}

function blockinessScore(
  gray: Float32Array,
  mask: Uint8Array,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number {
  const gx = new Float64Array(w)
  const gy = new Float64Array(h)
  // 只统计皮肤像素之间的梯度，避免头发、眉毛这类天然规律纹理被当成马赛克。
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0 + 1; x < x1; x += 1) {
      const p = y * w + x
      if (mask[p] && mask[p - 1]) gx[x] += Math.abs(gray[p] - gray[p - 1])
    }
  }
  for (let x = x0; x < x1; x += 1) {
    for (let y = y0 + 1; y < y1; y += 1) {
      const p = y * w + x
      if (mask[p] && mask[p - w]) gy[y] += Math.abs(gray[p] - gray[p - w])
    }
  }
  const ratio = Math.max(profilePeriodicity(gx, x0, x1), profilePeriodicity(gy, y0, y1))
  // 真实皮肤纹理的周期成分一般低于 0.25，马赛克会到 0.9 以上；0.35 起算，0.65 封顶。
  return Math.max(0, Math.min(100, Math.round(((ratio - 0.35) / 0.3) * 100)))
}

export async function analyzeSkinPhoto(dataUrl: string): Promise<SkinAnalysis> {
  const img = await loadImage(dataUrl)

  // 人脸检测失败不影响流程；检测器本身没加载起来时退回中心区域，不阻断用户。
  const detection = await detectFace(img)
  const faceBox = detection.box

  const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height))
  const w = Math.max(1, Math.round(img.width * scale))
  const h = Math.max(1, Math.round(img.height * scale))

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) {
    return {
      metrics: null,
      faceBox,
      quality: {
        brightness: 0,
        sharpness: 0,
        faceRatio: 0,
        blockiness: 0,
        blockers: ['浏览器无法读取这张图片，换一张 jpg/png 再试'],
        warnings: [],
        ok: false,
      },
    }
  }
  ctx.drawImage(img, 0, 0, w, h)
  const { data } = ctx.getImageData(0, 0, w, h)

  const rawRect = faceBox ? expandedFaceRect(faceBox, img.width, img.height, scale) : centerRect(img.width, img.height, scale)
  const x0 = Math.max(0, Math.floor(rawRect.x))
  const y0 = Math.max(0, Math.floor(rawRect.y))
  const x1 = Math.min(w, Math.ceil(rawRect.x + rawRect.width))
  const y1 = Math.min(h, Math.ceil(rawRect.y + rawRect.height))

  const gray = new Float32Array(w * h)
  const mask = new Uint8Array(w * h)
  let count = 0
  let sumL = 0
  let sumA = 0
  let sumB = 0
  let highlights = 0
  let graySum = 0
  let grayCount = 0

  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const p = y * w + x
      const idx = p * 4
      const r = data[idx]
      const g = data[idx + 1]
      const b = data[idx + 2]

      const lum = 0.299 * r + 0.587 * g + 0.114 * b
      gray[p] = lum
      graySum += lum
      grayCount += 1

      // YCbCr 肤色筛选，滤掉阴影、高光和背景。
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b
      if (lum < 45 || cr < 133 || cr > 173 || cb < 77 || cb > 127) continue

      const lab = rgbToLab(r, g, b)
      mask[p] = 1
      count += 1
      sumL += lab.l
      sumA += lab.a
      sumB += lab.b
      // L* 很高的像素多半是油光反光。
      if (lab.l > 82) highlights += 1
    }
  }

  // 拉普拉斯方差：对区域灰度做二阶差分，方差越小越糊、越大纹理越明显。
  let lapSum = 0
  let lapSqSum = 0
  let lapCount = 0
  for (let y = y0 + 1; y < y1 - 1; y += 1) {
    for (let x = x0 + 1; x < x1 - 1; x += 1) {
      const p = y * w + x
      if (!mask[p] || !mask[p - 1] || !mask[p + 1] || !mask[p - w] || !mask[p + w]) continue
      const lap = 4 * gray[p] - gray[p - 1] - gray[p + 1] - gray[p - w] - gray[p + w]
      lapSum += lap
      lapSqSum += lap * lap
      lapCount += 1
    }
  }
  const lapMean = lapCount > 0 ? lapSum / lapCount : 0
  const lapVar = lapCount > 0 ? lapSqSum / lapCount - lapMean * lapMean : 0
  // 用对数映射压到 0-100，避免个别噪点把数值拉爆。
  const sharpness = Math.max(0, Math.min(100, Math.round(Math.log10(1 + Math.max(0, lapVar)) * 30)))
  // 马赛克 / 像素化检测：拉普拉斯会把马赛克误判成清晰，这里单独拦。
  const blockiness = blockinessScore(gray, mask, w, h, x0, y0, x1, y1)

  const brightness = count > 0 ? sumL / count : grayCount > 0 ? (graySum / grayCount) * (100 / 255) : 0
  const faceRatio = faceBox ? (faceBox.width * faceBox.height) / (img.width * img.height) * 100 : 0

  let metrics: SkinMetrics | null = null
  if (count >= 200) {
    const lightness = sumL / count
    const redness = sumA / count
    const labB = sumB / count
    metrics = {
      lightness: Math.round(lightness * 10) / 10,
      ita: Math.round(itaFromLab(lightness, labB) * 10) / 10,
      redness: Math.round(redness * 10) / 10,
      shine: Math.round((highlights / count) * 100 * 10) / 10,
      texture: sharpness,
    }
  }

  const blockers: string[] = []
  const warnings: string[] = []

  if (!faceBox) {
    if (detection.supported) {
      blockers.push('没检测到人脸，请正对镜头，把脸放在画面中间')
    } else {
      // 检测器不可用时用中心区域估，宁可少拦一次也不让功能完全不可用。
      warnings.push('人脸检测没加载出来，已改用画面中心区域估算')
    }
  } else {
    if (faceRatio < 12) warnings.push('脸在画面里偏小，靠近一点会更准')
    if (faceRatio > 80) warnings.push('脸离镜头太近，往后退一点')
  }
  if (!metrics) {
    blockers.push('没识别到足够的皮肤区域，换一张自然光下的正脸')
  }
  if (brightness < 28) {
    blockers.push('照片太暗，去窗边或开灯后再拍')
  } else if (brightness < 38) {
    warnings.push('光线偏暗，再亮一点数值会更稳')
  }
  if (brightness > 92) {
    blockers.push('照片过曝了，避开直射光和反光')
  } else if (brightness > 82) {
    warnings.push('画面偏亮，注意别让反光影响判断')
  }
  if (sharpness < 8) {
    blockers.push('照片有点糊，拿稳手机、对好焦再拍')
  } else if (sharpness < 15) {
    warnings.push('清晰度一般，尽量拿稳手机再拍')
  }
  if (blockiness > 50) {
    blockers.push('照片打了马赛克或像素化严重，没法分析真实皮肤，请用原图拍摄')
  } else if (blockiness > 32) {
    warnings.push('画面有明显像素块，用未经压缩的原图会更准')
  }

  return {
    metrics,
    faceBox,
    quality: {
      brightness: Math.round(brightness * 10) / 10,
      sharpness,
      faceRatio: Math.round(faceRatio * 10) / 10,
      blockiness,
      blockers,
      warnings,
      ok: blockers.length === 0 && metrics !== null,
    },
  }
}
