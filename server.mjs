import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { readFile, stat, mkdir } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import pg from 'pg'

const { Pool } = pg

const PORT = Number(process.env.PORT || 8787)
const MOCK = process.env.LLM_MOCK === '1'
// 本地运行：server.mjs 在项目根，静态文件在 ./dist；
// 线上部署：server.mjs 被复制进 dist 与 index.html 同级，直接用脚本所在目录。
const HERE = resolve(fileURLToPath(new URL('.', import.meta.url)))
const DIST = existsSync(resolve(HERE, 'dist', 'index.html')) ? resolve(HERE, 'dist') : HERE
// 本地 SQLite 的数据目录（仅在没有 DATABASE_URL 时使用）。
const DATA_DIR = resolve(HERE, process.env.DATA_DIR || 'data')
const DB_PATH = resolve(DATA_DIR, 'app.db')
// 设置 DATABASE_URL（例如 Supabase 的 Postgres 连接串）时走云端数据库，数据重启不丢。
const DATABASE_URL = process.env.DATABASE_URL || ''
const USE_PG = DATABASE_URL.length > 0
const SESSION_COOKIE = 'fuji_session'
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000 // 30 天

// 注册限流：同一 IP 每小时最多 10 次注册，防止批量刷号（内存计数，重启清零）。
const REGISTER_WINDOW_MS = 60 * 60 * 1000
const REGISTER_MAX = 10
const registerHits = new Map()

function clientIp(req) {
  const forwarded = req.headers['x-forwarded-for']
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim()
  }
  return req.socket?.remoteAddress || 'unknown'
}

function hitRegisterLimit(req) {
  const ip = clientIp(req)
  const now = Date.now()
  const windowStart = now - REGISTER_WINDOW_MS
  const recent = (registerHits.get(ip) || []).filter((time) => time > windowStart)
  recent.push(now)
  registerHits.set(ip, recent)
  // 顺手清理已过期的其他 IP 记录，避免 Map 无限增长。
  if (registerHits.size > 5000) {
    for (const [key, times] of registerHits) {
      if (!times.some((time) => time > windowStart)) registerHits.delete(key)
    }
  }
  return recent.length > REGISTER_MAX
}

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
  // MediaPipe 人脸检测的 WASM 必须用 application/wasm，否则流式实例化会失败。
  '.wasm': 'application/wasm',
  '.tflite': 'application/octet-stream',
}

function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(payload))
}

const CSP = [
  "default-src 'self'",
  // MediaPipe 的人脸检测需要编译 WebAssembly，Chrome 要求在 CSP 里显式允许 wasm。
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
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

// ---------- 数据库（Postgres 或本地 SQLite） ----------
const SQLITE_DDL = `
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    avatar_url TEXT,
    avatar_data TEXT,
    recovery_hash TEXT,
    recovery_salt TEXT,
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
`

const PG_DDL = `
  CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    name TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    avatar_url TEXT,
    avatar_data TEXT,
    recovery_hash TEXT,
    recovery_salt TEXT,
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
`

let pgPool = null
let sqliteDb = null

async function initDb() {
  if (USE_PG) {
    pgPool = new Pool({
      connectionString: DATABASE_URL,
      ssl: { rejectUnauthorized: false },
    })
    await pgPool.query(PG_DDL)
    // 兼容早期没有 avatar_data 列的表
    try {
      await pgPool.query('ALTER TABLE users ADD COLUMN avatar_data TEXT')
    } catch {
      /* 列已存在 */
    }
    try {
      await pgPool.query('ALTER TABLE users ADD COLUMN recovery_hash TEXT')
    } catch {
      /* 列已存在 */
    }
    try {
      await pgPool.query('ALTER TABLE users ADD COLUMN recovery_salt TEXT')
    } catch {
      /* 列已存在 */
    }
    return
  }
  await mkdir(DATA_DIR, { recursive: true })
  sqliteDb = new DatabaseSync(DB_PATH)
  sqliteDb.exec(SQLITE_DDL)
  try {
    sqliteDb.exec('ALTER TABLE users ADD COLUMN avatar_data TEXT')
  } catch {
    /* 列已存在 */
  }
  try {
    sqliteDb.exec('ALTER TABLE users ADD COLUMN recovery_hash TEXT')
  } catch {
    /* 列已存在 */
  }
  try {
    sqliteDb.exec('ALTER TABLE users ADD COLUMN recovery_salt TEXT')
  } catch {
    /* 列已存在 */
  }
}

// 把 SQLite 风格的 ? 占位符转成 Postgres 的 $1,$2…
function toPg(sql) {
  let i = 0
  return sql.replace(/\?/g, () => `$${++i}`)
}

async function dbGet(sql, params = []) {
  if (USE_PG) {
    const result = await pgPool.query(toPg(sql), params)
    return result.rows[0] ?? null
  }
  return sqliteDb.prepare(sql).get(...params) ?? null
}

async function dbAll(sql, params = []) {
  if (USE_PG) {
    const result = await pgPool.query(toPg(sql), params)
    return result.rows
  }
  return sqliteDb.prepare(sql).all(...params)
}

async function dbRun(sql, params = []) {
  if (USE_PG) {
    await pgPool.query(toPg(sql), params)
    return
  }
  sqliteDb.prepare(sql).run(...params)
}

// ---------- 认证辅助 ----------
function hashPassword(password, salt) {
  return scryptSync(password, salt, 64).toString('hex')
}

function verifyPassword(password, salt, hash) {
  const input = scryptSync(password, salt, 64)
  const stored = Buffer.from(hash, 'hex')
  return input.length === stored.length && timingSafeEqual(input, stored)
}

// 恢复码：8 位、避开易混淆字符，形如 ABCD-EFGH；数据库只存哈希。
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function generateRecoveryCode() {
  const bytes = randomBytes(8)
  let raw = ''
  for (let i = 0; i < 8; i++) raw += RECOVERY_ALPHABET[bytes[i] % RECOVERY_ALPHABET.length]
  return `${raw.slice(0, 4)}-${raw.slice(4)}`
}

function normalizeRecoveryCode(value) {
  return String(value || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase()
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

async function currentUser(req) {
  const token = parseCookies(req)[SESSION_COOKIE]
  if (!token) return null
  const row = await dbGet('SELECT user_id, expires_at FROM sessions WHERE token = ?', [token])
  if (!row) return null
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await dbRun('DELETE FROM sessions WHERE token = ?', [token])
    return null
  }
  return (await dbGet('SELECT id, name, avatar_url FROM users WHERE id = ?', [row.user_id])) || null
}

// 未登录返回 null 并已写出 401；调用方拿到 null 直接 return。
async function requireAuth(req, res) {
  const user = await currentUser(req)
  if (!user) {
    sendJson(res, 401, { error: 'unauthorized', message: '请先登录' })
    return null
  }
  return user
}

async function createSession(userId) {
  const token = randomBytes(32).toString('hex')
  const now = new Date().toISOString()
  const expires = new Date(Date.now() + SESSION_TTL_MS).toISOString()
  await dbRun('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)', [
    token,
    userId,
    now,
    expires,
  ])
  return token
}

function publicUser(u) {
  return { id: u.id, name: u.name, avatar_url: u.avatar_url || null }
}

// ---------- 认证接口 ----------
async function handleAuthRegister(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' })
  if (hitRegisterLimit(req)) {
    return sendJson(res, 429, { error: 'rate_limited', message: '注册太频繁了，请过一会儿再试' })
  }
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
  const exists = await dbGet('SELECT id FROM users WHERE name = ?', [name])
  if (exists) {
    return sendJson(res, 409, { error: 'name_taken', message: '这个名字已经被注册了' })
  }
  const salt = randomBytes(16).toString('hex')
  const hash = hashPassword(password, salt)
  const recoveryCode = generateRecoveryCode()
  const recoverySalt = randomBytes(16).toString('hex')
  const recoveryHash = hashPassword(normalizeRecoveryCode(recoveryCode), recoverySalt)
  await dbRun(
    'INSERT INTO users (name, password_hash, salt, recovery_hash, recovery_salt, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [name, hash, salt, recoveryHash, recoverySalt, new Date().toISOString()]
  )
  const user = await dbGet('SELECT id, name, avatar_url FROM users WHERE name = ?', [name])
  const token = await createSession(user.id)
  setSessionCookie(res, token)
  // 恢复码明文只在注册成功时返回这一次，前端提示用户妥善保存。
  sendJson(res, 200, { user: publicUser(user), recoveryCode })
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
  const user = await dbGet(
    'SELECT id, name, avatar_url, password_hash, salt FROM users WHERE name = ?',
    [name]
  )
  if (!user) {
    return sendJson(res, 401, { error: 'not_found', message: '找不到这个档案，先注册一个吧' })
  }
  if (!verifyPassword(password, user.salt, user.password_hash)) {
    return sendJson(res, 401, { error: 'bad_password', message: '密码不对，再试试' })
  }
  const token = await createSession(user.id)
  setSessionCookie(res, token)
  sendJson(res, 200, { user: publicUser(user) })
}

// 用恢复码重置密码：不需要旧密码，也不依赖邮箱。
async function handleAuthReset(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' })
  let payload
  try {
    payload = JSON.parse(await readBody(req))
  } catch {
    return sendJson(res, 400, { error: 'bad_json', message: '请求格式不正确' })
  }
  const name = String(payload?.name || '').trim()
  const recoveryCode = normalizeRecoveryCode(payload?.recoveryCode)
  const password = String(payload?.password || '')
  if (password.length < 4) {
    return sendJson(res, 400, { error: 'weak_password', message: '新密码至少 4 位' })
  }
  const user = await dbGet('SELECT id, recovery_hash, recovery_salt FROM users WHERE name = ?', [name])
  if (!user || !user.recovery_hash) {
    return sendJson(res, 401, { error: 'bad_recovery', message: '用户名或恢复码不对' })
  }
  if (!verifyPassword(recoveryCode, user.recovery_salt, user.recovery_hash)) {
    return sendJson(res, 401, { error: 'bad_recovery', message: '用户名或恢复码不对' })
  }
  const salt = randomBytes(16).toString('hex')
  const hash = hashPassword(password, salt)
  await dbRun('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?', [hash, salt, user.id])
  // 重置后旧登录全部失效，需用新密码重新登录。
  await dbRun('DELETE FROM sessions WHERE user_id = ?', [user.id])
  sendJson(res, 200, { ok: true })
}

// 已登录用户重新生成恢复码（旧的立即失效），用于给老账号补上找回能力。
async function handleAuthRegenerateRecovery(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' })
  const user = await requireAuth(req, res)
  if (!user) return
  const recoveryCode = generateRecoveryCode()
  const recoverySalt = randomBytes(16).toString('hex')
  const recoveryHash = hashPassword(normalizeRecoveryCode(recoveryCode), recoverySalt)
  await dbRun('UPDATE users SET recovery_hash = ?, recovery_salt = ? WHERE id = ?', [
    recoveryHash,
    recoverySalt,
    user.id,
  ])
  sendJson(res, 200, { recoveryCode })
}

// 注销账号：需登录 + 密码二次确认，删除账号与其全部数据。
async function handleAuthDeleteAccount(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' })
  const user = await requireAuth(req, res)
  if (!user) return
  let payload
  try {
    payload = JSON.parse(await readBody(req))
  } catch {
    return sendJson(res, 400, { error: 'bad_json', message: '请求格式不正确' })
  }
  const password = String(payload?.password || '')
  const full = await dbGet('SELECT password_hash, salt FROM users WHERE id = ?', [user.id])
  if (!full || !verifyPassword(password, full.salt, full.password_hash)) {
    return sendJson(res, 401, { error: 'bad_password', message: '密码不对，无法注销' })
  }
  await dbRun('DELETE FROM sessions WHERE user_id = ?', [user.id])
  await dbRun('DELETE FROM user_data WHERE user_id = ?', [user.id])
  await dbRun('DELETE FROM users WHERE id = ?', [user.id])
  clearSessionCookie(res)
  sendJson(res, 200, { ok: true })
}

async function handleAuthLogout(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' })
  const token = parseCookies(req)[SESSION_COOKIE]
  if (token) await dbRun('DELETE FROM sessions WHERE token = ?', [token])
  clearSessionCookie(res)
  sendJson(res, 200, { ok: true })
}

async function handleAuthMe(req, res) {
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'method_not_allowed' })
  const user = await currentUser(req)
  if (!user) return sendJson(res, 401, { error: 'unauthorized', message: '请先登录' })
  sendJson(res, 200, { user: publicUser(user) })
}

// ---------- 数据接口 ----------
// chat 必须是对象（按日期存对话），默认值不能是数组，否则前端按日期写入会丢数据。
const EMPTY_DATA = { profile: null, logs: {}, diagnosis: {}, chat: {} }
const DATA_FIELDS = new Set(['profile', 'logs', 'diagnosis', 'chat'])

async function handleGetData(req, res) {
  const user = await requireAuth(req, res)
  if (!user) return
  const row = await dbGet('SELECT profile, logs, diagnosis, chat FROM user_data WHERE user_id = ?', [
    user.id,
  ])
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
  const user = await requireAuth(req, res)
  if (!user) return
  if (req.method !== 'PUT') return sendJson(res, 405, { error: 'method_not_allowed' })
  if (!DATA_FIELDS.has(field)) return sendJson(res, 400, { error: 'bad_field' })
  let payload
  try {
    payload = JSON.parse(await readBody(req, 2 * 1024 * 1024))
  } catch {
    return sendJson(res, 400, { error: 'bad_json', message: '数据格式不正确' })
  }
  const json = JSON.stringify(payload)
  const now = new Date().toISOString()
  const existing = await dbGet('SELECT user_id FROM user_data WHERE user_id = ?', [user.id])
  if (existing) {
    await dbRun(`UPDATE user_data SET ${field} = ?, updated_at = ? WHERE user_id = ?`, [
      json,
      now,
      user.id,
    ])
  } else {
    await dbRun(`INSERT INTO user_data (user_id, ${field}, updated_at) VALUES (?, ?, ?)`, [
      user.id,
      json,
      now,
    ])
  }
  sendJson(res, 200, { ok: true })
}

// ---------- 头像（存数据库，不依赖服务器磁盘） ----------
async function handleAvatarUpload(req, res) {
  const user = await requireAuth(req, res)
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
  if (Buffer.byteLength(match[2], 'base64') > 2 * 1024 * 1024) {
    return sendJson(res, 400, { error: 'too_large', message: '图片太大了，请压缩后再试' })
  }
  // URL 带版本参数，换头像后浏览器不会用旧缓存。
  const url = `/avatars/${user.id}?v=${Date.now()}`
  await dbRun('UPDATE users SET avatar_data = ?, avatar_url = ? WHERE id = ?', [
    dataUrl,
    url,
    user.id,
  ])
  sendJson(res, 200, { url })
}

async function handleAvatarFile(req, res, pathname) {
  const id = Number(pathname.slice('/avatars/'.length))
  if (!Number.isInteger(id) || id <= 0) {
    res.statusCode = 404
    return res.end('Not found')
  }
  const row = await dbGet('SELECT avatar_data FROM users WHERE id = ?', [id])
  const dataUrl = row?.avatar_data
  if (!dataUrl) {
    res.statusCode = 404
    return res.end('Not found')
  }
  const match = /^data:(image\/[a-z+]+);base64,(.+)$/.exec(dataUrl)
  if (!match) {
    res.statusCode = 404
    return res.end('Not found')
  }
  res.setHeader('Content-Type', match[1])
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
  res.end(Buffer.from(match[2], 'base64'))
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

  if (!(await requireAuth(req, res))) return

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
        // 温度调低，减少自由发挥和编造，措辞更稳、更像专业建议。
        temperature: 0.35,
        max_tokens: 800,
      }),
      signal: AbortSignal.timeout(30000),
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

// ---------- 语音转写转发（OpenAI 兼容 /audio/transcriptions） ----------
const STT_MOCK_TEXT = '今天睡得有点晚，早上起来脸上有点油。'

function audioFileName(mime) {
  if (mime.includes('mp4') || mime.includes('m4a')) return 'voice.mp4'
  if (mime.includes('ogg')) return 'voice.ogg'
  if (mime.includes('wav')) return 'voice.wav'
  return 'voice.webm'
}

async function handleStt(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'method_not_allowed' })
    return
  }

  if (MOCK) {
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 500))
    sendJson(res, 200, { text: STT_MOCK_TEXT, mock: true })
    return
  }

  if (!(await requireAuth(req, res))) return

  let payload
  try {
    payload = JSON.parse(await readBody(req, 8 * 1024 * 1024))
  } catch {
    sendJson(res, 400, { error: 'bad_json' })
    return
  }

  const audio = String(payload?.audio || '')
  const match = /^data:(audio\/[a-z0-9.+-]+);base64,(.+)$/i.exec(audio)
  if (!match) {
    sendJson(res, 400, { error: 'invalid_audio' })
    return
  }
  const mime = match[1]
  const buffer = Buffer.from(match[2], 'base64')
  if (buffer.length > 6 * 1024 * 1024) {
    sendJson(res, 413, { error: 'audio_too_large' })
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
    const form = new FormData()
    form.append('model', model)
    form.append('file', new Blob([buffer], { type: mime }), audioFileName(mime))
    const upstream = await fetch(`${baseUrl}/audio/transcriptions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(30000),
    })

    if (!upstream.ok) {
      await upstream.text()
      console.error('[stt] upstream error', upstream.status)
      sendJson(res, 502, { error: 'upstream_error' })
      return
    }

    const data = await upstream.json()
    const text = typeof data?.text === 'string' ? data.text.trim() : ''
    if (!text) {
      sendJson(res, 502, { error: 'empty_text' })
      return
    }

    sendJson(res, 200, { text })
  } catch (error) {
    console.error('[stt] request failed', error)
    sendJson(res, 502, { error: 'upstream_unreachable' })
  }
}

const MOCK_DIAGNOSIS = JSON.stringify({  issues: [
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

  if (!(await requireAuth(req, res))) return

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

await initDb()

const server = createServer((req, res) => {
  applySecurityHeaders(res)
  const url = new URL(req.url || '/', 'http://localhost')
  const pathname = url.pathname

  // 认证
  if (pathname === '/api/auth/register') return void handleAuthRegister(req, res)
  if (pathname === '/api/auth/login') return void handleAuthLogin(req, res)
  if (pathname === '/api/auth/reset') return void handleAuthReset(req, res)
  if (pathname === '/api/auth/delete') return void handleAuthDeleteAccount(req, res)
  if (pathname === '/api/auth/recovery') return void handleAuthRegenerateRecovery(req, res)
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
  if (pathname === '/api/stt') return void handleStt(req, res)

  if (pathname === '/api/health') {
    sendJson(res, 200, { ok: true, mock: MOCK, db: USE_PG ? 'postgres' : 'sqlite' })
    return
  }

  void handleStatic(req, res)
})

server.listen(PORT, '0.0.0.0', () => {
  console.log(
    `[server] http://0.0.0.0:${PORT}  llm=${MOCK ? 'mock' : 'byok'}  db=${USE_PG ? 'postgres' : `sqlite(${DB_PATH})`}`
  )
})
