// 后端接口封装：所有请求同源（/api/*），登录态由 HttpOnly Cookie 自动携带。
// 失败时统一抛出可读的中文错误，交给调用方展示。

export interface ApiUser {
  id: number
  name: string
  avatar_url: string | null
}

export interface ServerData {
  profile: unknown
  logs: unknown
  diagnosis: unknown
  chat: unknown
}

interface ApiError {
  error?: string
  message?: string
}

async function parseError(res: Response): Promise<string> {
  let body: ApiError = {}
  try {
    body = (await res.json()) as ApiError
  } catch {
    // 非 JSON 响应时退回状态码
  }
  return body.message || body.error || `请求失败（${res.status}）`
}

// 登录 / 注册 / 登出 / 当前用户
export async function apiRegister(
  name: string,
  password: string
): Promise<{ user: ApiUser; recoveryCode: string }> {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, password }),
  })
  if (!res.ok) throw new Error(await parseError(res))
  return (await res.json()) as { user: ApiUser; recoveryCode: string }
}

export async function apiReset(name: string, recoveryCode: string, password: string): Promise<void> {
  const res = await fetch('/api/auth/reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, recoveryCode, password }),
  })
  if (!res.ok) throw new Error(await parseError(res))
}

export async function apiDeleteAccount(password: string): Promise<void> {
  const res = await fetch('/api/auth/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  })
  if (!res.ok) throw new Error(await parseError(res))
}

export async function apiRegenerateRecovery(): Promise<string> {
  const res = await fetch('/api/auth/recovery', { method: 'POST' })
  if (!res.ok) throw new Error(await parseError(res))
  return ((await res.json()) as { recoveryCode: string }).recoveryCode
}

export async function apiLogin(name: string, password: string): Promise<ApiUser> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, password }),
  })
  if (!res.ok) throw new Error(await parseError(res))
  return ((await res.json()) as { user: ApiUser }).user
}

export async function apiLogout(): Promise<void> {
  await fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined)
}

// 未登录返回 null（而不是抛错），方便启动时静默判断。
export async function apiMe(): Promise<ApiUser | null> {
  try {
    const res = await fetch('/api/auth/me')
    if (!res.ok) return null
    return ((await res.json()) as { user: ApiUser }).user
  } catch {
    return null
  }
}

// 数据快照
export async function apiFetchData(): Promise<ServerData | null> {
  try {
    const res = await fetch('/api/data')
    if (!res.ok) return null
    return (await res.json()) as ServerData
  } catch {
    return null
  }
}

export type DataField = 'profile' | 'logs' | 'diagnosis' | 'chat'

export async function apiPutData(field: DataField, value: unknown): Promise<void> {
  try {
    await fetch(`/api/data/${field}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(value),
    })
  } catch {
    // 网络异常时静默失败，本地缓存仍在，下次改动会重试
  }
}

// 头像：传入 base64 data URL，返回可直接访问的 url（如 /avatars/xxx.jpg）
export async function apiUploadAvatar(image: string): Promise<string> {
  const res = await fetch('/api/avatar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ image }),
  })
  if (!res.ok) throw new Error(await parseError(res))
  return ((await res.json()) as { url: string }).url
}
