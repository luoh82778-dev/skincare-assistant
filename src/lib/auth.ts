import { apiLogin, apiLogout, apiRegister, type ApiUser } from './api'
import { setCurrentUser } from './storage'

// 账号体系已迁到服务端：这里只负责调用后端接口，
// 登录态由后端下发的 HttpOnly Cookie 维持，前端不再保存密码哈希。

export type { ApiUser }

// 当前用户设置到 storage，用于把本地缓存按档案分区（fuji.u.<名字>.*）。
function activate(user: ApiUser): void {
  setCurrentUser(user.name)
}

// 返回 null 表示成功，返回字符串表示要展示给用户的错误。
export async function register(name: string, password: string): Promise<string | null> {
  const trimmed = name.trim()
  if (trimmed.length < 2) return '档案名至少 2 个字符'
  if (trimmed.length > 20) return '档案名最多 20 个字符'
  if (password.length < 4) return '密码至少 4 位'
  try {
    const user = await apiRegister(trimmed, password)
    activate(user)
    return null
  } catch (error) {
    return error instanceof Error ? error.message : '注册失败，稍后再试'
  }
}

export async function login(name: string, password: string): Promise<string | null> {
  try {
    const user = await apiLogin(name.trim(), password)
    activate(user)
    return null
  } catch (error) {
    return error instanceof Error ? error.message : '登录失败，稍后再试'
  }
}

// 同步清理本地登录标记，后端会话在后台异步删除。
export function logout(): void {
  setCurrentUser(null)
  void apiLogout()
}
