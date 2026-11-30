import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { readFile, stat, writeFile, mkdir, unlink } from 'node:fs/promises'
import { extname, resolve, sep, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'

const PORT = Number(process.env.PORT || 8787)
const MOCK = process.env.LLM_MOCK === '1'
// 本地运行：server.mjs 在项目根，静态文件在 ./dist；
// 线上部署：server.mjs 被复制进 dist 与 index.html 同级，直接用脚本所在目录。
const HERE = resolve(fileURLToPath(new URL('.', import.meta.url)))
const DIST = existsSync(resolve(HERE, 'dist', 'index.html')) ? resolve(HERE, 'dist') : HERE
// 数据目录可通过环境变量配置，云平台挂持久磁盘时把 DATA_DIR 指向挂载点即可。
const DATA_DIR = resolve(HERE, process.env.DATA_DIR || 'data')
const AVATAR_DIR = resolve(DATA_DIR, 'avatars')
const DB_PATH = resolve(DATA_DIR, 'app.db')
const SESSION_COOKIE = 'fuji_session'
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000 // 30 天

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
}

function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(payload))
}

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')

// 统一安全响应头：限制外链资源、禁止被嵌套、避免 MIME 嗅探与 Referer 泄露。
function applySecurityHeaders(res) {
  res.setHeader('Content-Security-Policy', CSP)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'no-referrer')
}

function readBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolveBody, rejectBody) => {
    let body = ''
    req.on('data', (chunk) => {
      body += chunk
      if (body.length > maxBytes) {
        rejectBody(new Error('payload_too_large'))
        req.destroy()
      }
    })
    req.on('end', () => resolveBody(body))
    req.on('error', rejectBody)
  })
}

// ---------- 数据库 ----------
// 先确保数据目录存在，再打开数据库（SQLite 不会自动创建父目录）
await mkdir(DATA_DIR, { recursive: true })
await mkdir(AVATAR_DIR, { recursive: true })
const db = new DatabaseSync(DB_PATH)
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    avatar_url TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS user_data (
    user_id INTEGER PRIMARY KEY,
    profile TEXT,
    logs TEXT,
    diagnosis TEXT,
    chat TEXT,
    updated_at TEXT NOT NULL
  );
`)

// ---------- 认证辅助 ----------
function hashPassword(password, salt) {
  return scryptSync(password, salt, 64).toString('hex')
}

function verifyPassword(password, salt, hash) {
  const input = scryptSync(password, salt, 64)
  const stored = Buffer.from(hash, 'hex')
  return input.length === stored.length && timingSafeEqual(input, stored)
}

function parseCookies(req) {
  const header = req.headers.cookie || ''
  const out = {}
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx === -1) continue
    out[part.slice(0, idx).trim()] = part.slice(idx + 1).trim()
  }
  return out
}

function setSessionCookie(res, token) {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
  )
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`)
}

function currentUser(req) {
  const token = parseCookies(req)[SESSION_COOKIE]
  if (!token) return null
  const row = db.prepare('SELECT user_id, expires_at FROM sessions WHERE token = ?').get(token)
  if (!row) return null
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token)
    return null
  }
  const user = db.prepare('SELECT id, name, avatar_url FROM users WHERE id = ?').get(row.user_id)
  return user || null
}

// 未登录返回 null 并已写出 401；调用方拿到 null 直接 return。
function requireAuth(req, res) {
  const user = currentUser(req)
  if (!user) {
    sendJson(res, 401, { error: 'unauthorized', message: '请先登录' })
    return null
  }
  return user
}

function createSession(userId) {
  const token = randomBytes(32).toString('hex')
  const now = new Date().toISOString()
  const expires = new Date(Date.now() + SESSION_TTL_MS).toISOString()
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    token,
    userId,
    now,
    expires
  )
  return token
}

function publicUser(u) {
  return { id: u.id, name: u.name, avatar_url: u.avatar_url || null }
}

// ---------- 认证接口 ----------
async function handleAuthRegister(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' })
  let payload
  try {
    payload = JSON.parse(await readBody(req))
  } catch {
    return sendJson(res, 400, { error: 'bad_json', message: '请求格式不正确' })
  }
  const name = String(payload?.name || '').trim()
  const password = String(payload?.password || '')
  if (name.length < 2 || name.length > 20) {
    return sendJson(res, 400, { error: 'invalid_name', message: '用户名需要 2-20 个字符' })
  }
  if (password.length < 4) {
    return sendJson(res, 400, { error: 'weak_password', message: '密码至少 4 位' })
  }
  const exists = db.prepare('SELECT id FROM users WHERE name = ?').get(name)
  if (exists) {
    return sendJson(res, 409, { error: 'name_taken', message: '这个名字已经被注册了' })
  }
  const salt = randomBytes(16).toString('hex')
  const hash = hashPassword(password, salt)
  const info = db
    .prepare('INSERT INTO users (name, password_hash, salt, created_at) VALUES (?, ?, ?, ?)')
    .run(name, hash, salt, new Date().toISOString())
  const userId = Number(info.lastInsertRowid)
  const token = createSession(userId)
  setSessionCookie(res, token)
  const user = db.prepare('SELECT id, name, avatar_url FROM users WHERE id = ?').get(userId)
  sendJson(res, 200, { user: publicUser(user) })
}

async function handleAuthLogin(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' })
  let payload
  try {
    payload = JSON.parse(await readBody(req))
  } catch {
    return sendJson(res, 400, { error: 'bad_json', message: '请求格式不正确' })
  }
  const name = String(payload?.name || '').trim()
  const password = String(payload?.password || '')
  const user = db.prepare('SELECT id, name, avatar_url, password_hash, salt FROM users WHERE name = ?').get(name)
  if (!user) {
    return sendJson(res, 401, { error: 'not_found', message: '找不到这个档案，先注册一个吧' })
  }
  if (!verifyPassword(password, user.salt, user.password_hash)) {
    return sendJson(res, 401, { error: 'bad_password', message: '密码不对，再试试' })
  }
  const token = createSession(user.id)
  setSessionCookie(res, token)
  sendJson(res, 200, { user: publicUser(user) })
}

async function handleAuthLogout(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' })
  const token = parseCookies(req)[SESSION_COOKIE]
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token)
  clearSessionCookie(res)
  sendJson(res, 200, { ok: true })
}

async function handleAuthMe(req, res) {
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'method_not_allowed' })
  const user = currentUser(req)
  if (!user) return sendJson(res, 401, { error: 'unauthorized', message: '请先登录' })
  sendJson(res, 200, { user: publicUser(user) })
}

// ---------- 数据接口 ----------
const EMPTY_DATA = { profile: null, logs: {}, diagnosis: {}, chat: [] }

async function handleGetData(req, res) {
  const user = requireAuth(req, res)
  if (!user) return
  const row = db
    .prepare('SELECT profile, logs, diagnosis, chat FROM user_data WHERE user_id = ?')
    .get(user.id)
  const parse = (v, fallback) => {
    if (v == null) return fallback
    try {
      return JSON.parse(v)
    } catch {
      return fallback
    }
  }
  sendJson(res, 200, {
    profile: parse(row?.profile, EMPTY_DATA.profile),
    logs: parse(row?.logs, EMPTY_DATA.logs),
    diagnosis: parse(row?.diagnosis, EMPTY_DATA.diagnosis),
    chat: parse(row?.chat, EMPTY_DATA.chat),
  })
}

async function handlePutData(req, res, field) {
  const user = requireAuth(req, res)
  if (!user) return
  if (req.method !== 'PUT') return sendJson(res, 405, { error: 'method_not_allowed' })
  let payload
  try {
    payload = JSON.parse(await readBody(req, 2 * 1024 * 1024))
  } catch {
    return sendJson(res, 400, { error: 'bad_json', message: '数据格式不正确' })
  }
  const json = JSON.stringify(payload)
  const now = new Date().toISOString()
  const existing = db.prepare('SELECT user_id FROM user_data WHERE user_id = ?').get(user.id)
  if (existing) {
    db.prepare(`UPDATE user_data SET ${field} = ?, updated_at = ? WHERE user_id = ?`).run(json, now, user.id)
  } else {
    db.prepare(
      `INSERT INTO user_data (user_id, ${field}, updated_at) VALUES (?, ?, ?)`
    ).run(user.id, json, now)
  }
  sendJson(res, 200, { ok: true })
}

// ---------- 头像 ----------
async function handleAvatarUpload(req, res) {
  const user = requireAuth(req, res)
  if (!user) return
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' })
  let payload
  try {
    payload = JSON.parse(await readBody(req, 3 * 1024 * 1024))
  } catch {
    return sendJson(res, 400, { error: 'bad_json', message: '请求格式不正确' })
  }
  const dataUrl = String(payload?.image || '')
  const match = /^data:image\/(png|jpe?g|webp);base64,(.+)$/.exec(dataUrl)
  if (!match) {
    return sendJson(res, 400, { error: 'invalid_image', message: '请上传图片文件' })
  }
  const ext = match[1] === 'jpg' ? 'jpg' : match[1]
  let buffer
  try {
    buffer = Buffer.from(match[2], 'base64')
  } catch {
    return sendJson(res, 400, { error: 'invalid_image', message: '图片解码失败' })
  }
  if (buffer.length > 2 * 1024 * 1024) {
    return sendJson(res, 400, { error: 'too_large', message: '图片太大了，请压缩后再试' })
  }
  const fileName = `${Date.now()}-${randomBytes(8).toString('hex')}.${ext}`
  await writeFile(resolve(AVATAR_DIR, fileName), buffer)
  const url = `/avatars/${fileName}`
  // 删除该用户旧头像文件（防止堆积），失败不影响主流程
  try {
    const old = db.prepare('SELECT avatar_url FROM users WHERE id = ?').get(user.id)
    if (old?.avatar_url && old.avatar_url.startsWith('/avatars/')) {
      const oldFile = basename(old.avatar_url)
      const oldPath = resolve(AVATAR_DIR, oldFile)
      if (oldPath.startsWith(AVATAR_DIR + sep) && existsSync(oldPath)) await unlink(oldPath)
    }
  } catch {
    /* ignore */
  }
  db.prepare('UPDATE users SET avatar_url = ? WHERE id = ?').run(url, user.id)
  sendJson(res, 200, { url })
}

async function handleAvatarFile(req, res, pathname) {
  const name = basename(pathname)
  // 防路径穿越：只允许纯文件名
  if (!name || name.includes('..') || name.includes('/') || name.includes('\\')) {
    res.statusCode = 404
    return res.end('Not found')
  }
  const target = resolve(AVATAR_DIR, name)
  if (!target.startsWith(AVATAR_DIR + sep)) {
    res.statusCode = 403
    return res.end('Forbidden')
  }
  try {
    const data = await readFile(target)
    res.setHeader('Content-Type', MIME[extname(target)] || 'application/octet-stream')
    res.end(data)
  } catch {
    res.statusCode = 404
    res.end('Not found')
  }
}

// ---------- 原有 LLM 转发 ----------
const MOCK_REPLY =
  '先别急着补救。火锅配奶茶，今晚的重点是控油、补水和少糖。\n\n结合你的混合皮，T 区容易出油、两颊又怕过度清洁。可以按这个顺序来：\n1. 用温和洁面洗掉多余油脂，酸和 A 醇今晚先停。\n2. 下一餐换成柚子、猕猴桃这类低糖水果，别再补甜饮。\n\n今晚尽量 11 点前睡，明早的出油和泛红会轻很多。'

async function handleChat(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'method_not_allowed' })
    return
  }

  if (MOCK) {
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 500))
    sendJson(res, 200, { text: MOCK_REPLY, mock: true })
    return
  }

  if (!requireAuth(req, res)) return

  let payload
  try {
    payload = JSON.parse(await readBody(req))
  } catch {
    sendJson(res, 400, { error: 'bad_json' })
    return
  }

  const messages = Array.isArray(payload?.messages) ? payload.messages : []
  if (messages.length === 0) {
    sendJson(res, 400, { error: 'empty_messages' })
    return
  }

  const requestConfig = payload?.config || {}
  const baseUrl = String(requestConfig.baseUrl || '').replace(/\/+$/, '')
  const apiKey = String(requestConfig.apiKey || '')
  const model = String(requestConfig.model || '')

  if (!baseUrl.startsWith('https://')) {
    sendJson(res, 400, { error: 'invalid_base_url' })
    return
  }
  if (!apiKey || !model) {
    sendJson(res, 400, { error: 'missing_config' })
    return
  }

  try {
    const upstream = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.6,
        max_tokens: 500,
      }),
      signal: AbortSignal.timeout(20000),
    })

    if (!upstream.ok) {
      await upstream.arrayBuffer()
      console.error('[llm] upstream error', upstream.status)
      sendJson(res, 502, { error: 'upstream_error' })
      return
    }

    const data = await upstream.json()
    const text = data?.choices?.[0]?.message?.content
    if (typeof text !== 'string' || !text.trim()) {
      sendJson(res, 502, { error: 'empty_completion' })
      return
    }

    sendJson(res, 200, { text: text.trim() })
  } catch (error) {
    console.error('[llm] request failed', error)
    sendJson(res, 502, { error: 'upstream_unreachable' })
  }
}

const MOCK_DIAGNOSIS = JSON.stringify({
  issues: [
    { id: 'dullness', name: '暗沉', severity: '中', note: 'T 区和下巴肤色不均，看起来没气色。' },
    { id: 'closed-comedone', name: '闭口', severity: '轻', note: '额头和鼻翼有少量小颗粒，摸起来不平滑。' },
    { id: 'oiliness', name: '出油', severity: '中', note: '鼻尖和额头泛油光，毛孔略明显。' },
  ],
  summary: '整体屏障还算稳，主要是暗沉和轻微闭口，没有明显炎症痘。',
  suggestion: '今晚温和清洁后重点保湿，先停刷酸；明早出门把防晒涂够，暗沉会淡得快一些。',
})

async function handleVision(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'method_not_allowed' })
    return
  }

  if (MOCK) {
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 800))
    sendJson(res, 200, { text: MOCK_DIAGNOSIS, mock: true })
    return
  }

  if (!requireAuth(req, res)) return

  let payload
  try {
    payload = JSON.parse(await readBody(req, 6 * 1024 * 1024))
  } catch {
    sendJson(res, 400, { error: 'bad_json' })
    return
  }

  const prompt = String(payload?.prompt || '').trim()
  const image = String(payload?.image || '')
  const requestConfig = payload?.config || {}
  const baseUrl = String(requestConfig.baseUrl || '').replace(/\/+$/, '')
  const apiKey = String(requestConfig.apiKey || '')
  const model = String(requestConfig.model || '')

  if (!prompt || !image) {
    sendJson(res, 400, { error: 'missing_image_or_prompt' })
    return
  }
  if (!baseUrl.startsWith('https://')) {
    sendJson(res, 400, { error: 'invalid_base_url' })
    return
  }
  if (!apiKey || !model) {
    sendJson(res, 400, { error: 'missing_config' })
    return
  }

  const messages = [
    {
      role: 'user',
      content: [
        { type: 'text', text: prompt },
        { type: 'image_url', image_url: { url: image } },
      ],
    },
  ]

  console.log('[vision] request image_bytes=', image.length, 'model=', model)

  try {
    const upstream = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.3,
        max_tokens: 1500,
      }),
      signal: AbortSignal.timeout(25000),
    })

    if (!upstream.ok) {
      let detail = ''
      try {
        const raw = await upstream.text()
        try {
          const parsed = JSON.parse(raw)
          detail = String(parsed?.error?.message || parsed?.message || parsed?.error || raw)
        } catch {
          detail = raw
        }
      } catch {
        // 读不到响应体时只返回状态码。
      }
      detail = detail.replace(/\s+/g, ' ').trim().slice(0, 300)
      console.error('[vision] upstream error', upstream.status, detail)
      sendJson(res, 502, { error: 'upstream_error', status: upstream.status, detail })
      return
    }

    const data = await upstream.json()
    const rawContent = data?.choices?.[0]?.message?.content
    // 少数服务商把 content 返回成数组分片，拼回纯文本再解析。
    const text = Array.isArray(rawContent)
      ? rawContent
          .map((part) => (typeof part === 'string' ? part : String(part?.text ?? '')))
          .join('')
      : rawContent
    if (typeof text !== 'string' || !text.trim()) {
      const keys = Object.keys(data?.choices?.[0]?.message ?? {})
      console.error('[vision] empty completion, message keys:', keys.join(','))
      sendJson(res, 502, {
        error: 'empty_completion',
        detail: keys.length > 0 ? `模型返回字段：${keys.join(',')}` : '',
      })
      return
    }

    console.log('[vision] ok', text.length)
    sendJson(res, 200, { text: text.trim() })
  } catch (error) {
    console.error('[vision] request failed', error?.message || error)
    sendJson(res, 502, {
      error: 'upstream_unreachable',
      detail: String(error?.message ?? '').slice(0, 200),
    })
  }
}

async function handleStatic(req, res) {
  const url = new URL(req.url || '/', 'http://localhost')
  let pathname = decodeURIComponent(url.pathname)
  if (pathname === '/') pathname = '/index.html'

  const filePath = resolve(DIST, `.${pathname}`)
  if (!filePath.startsWith(DIST + sep) && filePath !== DIST) {
    res.statusCode = 403
    res.end('Forbidden')
    return
  }

  let target = filePath
  try {
    const info = await stat(target)
    if (info.isDirectory()) target = resolve(target, 'index.html')
  } catch {
    target = resolve(DIST, 'index.html')
  }

  try {
    const data = await readFile(target)
    res.setHeader('Content-Type', MIME[extname(target)] || 'application/octet-stream')
    res.end(data)
  } catch {
    res.statusCode = 404
    res.end('Not found')
  }
}

const server = createServer((req, res) => {
  applySecurityHeaders(res)
  const url = new URL(req.url || '/', 'http://localhost')
  const pathname = url.pathname

  // 认证
  if (pathname === '/api/auth/register') return void handleAuthRegister(req, res)
  if (pathname === '/api/auth/login') return void handleAuthLogin(req, res)
  if (pathname === '/api/auth/logout') return void handleAuthLogout(req, res)
  if (pathname === '/api/auth/me') return void handleAuthMe(req, res)

  // 数据
  if (pathname === '/api/data' && req.method === 'GET') return void handleGetData(req, res)
  if (pathname === '/api/data/profile') return void handlePutData(req, res, 'profile')
  if (pathname === '/api/data/logs') return void handlePutData(req, res, 'logs')
  if (pathname === '/api/data/diagnosis') return void handlePutData(req, res, 'diagnosis')
  if (pathname === '/api/data/chat') return void handlePutData(req, res, 'chat')

  // 头像
  if (pathname === '/api/avatar') return void handleAvatarUpload(req, res)
  if (pathname.startsWith('/avatars/')) return void handleAvatarFile(req, res, pathname)

  // LLM 转发（保持原前缀匹配）
  if (pathname.startsWith('/api/vision')) return void handleVision(req, res)
  if (pathname.startsWith('/api/chat')) return void handleChat(req, res)

  if (pathname === '/api/health') {
    sendJson(res, 200, { ok: true, mock: MOCK })
    return
  }

  void handleStatic(req, res)
})

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[server] http://0.0.0.0:${PORT}  llm=${MOCK ? 'mock' : 'byok'}  data=${DATA_DIR}`)
})
