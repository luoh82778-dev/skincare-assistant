import { apiLogin, apiLogout, apiRegister, apiReset, type ApiUser } from './api'
import { setCurrentUser } from './storage'

// 账号体系已迁到服务端：这里只负责调用后端接口，
// 登录态由后端下发的 HttpOnly Cookie 维持，前端不再保存密码哈希。

export type { ApiUser }

// 当前用户设置到 storage，用于把本地缓存按档案分区（fuji.u.<名字>.*）。
function activate(user: ApiUser): void {
  setCurrentUser(user.name)
}

// 注册成功返回恢复码（只出现这一次）；失败返回 error 文案。
export async function register(
  name: string,
  password: string
): Promise<{ recoveryCode: string } | { error: string }> {
  const trimmed = name.trim()
  if (trimmed.length < 2) return { error: '档案名至少 2 个字符' }
  if (trimmed.length > 20) return { error: '档案名最多 20 个字符' }
  if (password.length < 4) return { error: '密码至少 4 位' }
  try {
    const { user, recoveryCode } = await apiRegister(trimmed, password)
    activate(user)
    return { recoveryCode }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '注册失败，稍后再试' }
  }
}

// 用恢复码重置密码，返回 null 表示成功。
export async function resetPassword(
  name: string,
  recoveryCode: string,
  password: string
): Promise<string | null> {
  if (!name.trim()) return '请填写用户名'
  if (!recoveryCode.trim()) return '请填写恢复码'
  if (password.length < 4) return '新密码至少 4 位'
  try {
    await apiReset(name.trim(), recoveryCode.trim(), password)
    return null
  } catch (error) {
    return error instanceof Error ? error.message : '重置失败，稍后再试'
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
