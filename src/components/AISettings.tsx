import { useEffect, useState } from 'react'
import type { LLMConfig } from '../types'
import { testLLM } from '../lib/llm'
import { isLLMRemembered } from '../lib/storage'

const PRESETS = [
  { label: '豆包', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: '' },
  { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
]

export function AISettings({
  open,
  config,
  onClose,
  onSave,
}: {
  open: boolean
  config: LLMConfig | null
  onClose: () => void
  onSave: (config: LLMConfig | null, remember: boolean) => void
}) {
  const [baseUrl, setBaseUrl] = useState('')
  const [model, setModel] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [remember, setRemember] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [testing, setTesting] = useState(false)
  const [testPassed, setTestPassed] = useState(false)

  useEffect(() => {
    if (!open) return
    setBaseUrl(config?.baseUrl ?? 'https://ark.cn-beijing.volces.com/api/v3')
    setModel(config?.model ?? '')
    setApiKey('')
    setRemember(isLLMRemembered())
    setError(null)
    setTesting(false)
    setTestPassed(false)
  }, [open, config])

  if (!open) return null

  const effectiveKey = apiKey.trim() || config?.apiKey || ''

  const buildConfig = (): LLMConfig | null => {
    if (!baseUrl.trim() || !model.trim() || !effectiveKey) return null
    return { baseUrl: baseUrl.trim(), model: model.trim(), apiKey: effectiveKey }
  }

  const handleTest = async () => {
    const next = buildConfig()
    if (!next) {
      setError('接口地址、模型和 API Key 都要填写')
      return
    }
    setError(null)
    setTestPassed(false)
    setTesting(true)
    const ok = await testLLM(next)
    setTesting(false)
    setTestPassed(ok)
    if (!ok) setError('连接失败，检查地址、模型名或 Key 是否正确')
  }

  const handleSave = () => {
    const next = buildConfig()
    if (!next) {
      setError('接口地址、模型和 API Key 都要填写')
      return
    }
    onSave(next, remember)
  }

  return (
    <div className="sheet-overlay" onClick={onClose} role="presentation">
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label="AI 设置"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sheet-head">
          <h2>AI 设置</h2>
          <button type="button" className="sheet-close" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </div>
        <p className="sheet-desc">
          填写你自己的模型 Key。默认只在本次会话有效，关闭标签页后自动清除。
        </p>

        <div className="preset-row">
          {PRESETS.map((preset) => (
            <button
              type="button"
              className="preset-btn"
              key={preset.label}
              onClick={() => {
                setBaseUrl(preset.baseUrl)
                if (preset.model) setModel(preset.model)
                setTestPassed(false)
                setError(null)
              }}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <label className="field">
          <span>接口地址</span>
          <input
            value={baseUrl}
            onChange={(event) => setBaseUrl(event.target.value)}
            placeholder="https://api.deepseek.com/v1"
            autoComplete="off"
            spellCheck={false}
          />
        </label>

        <label className="field">
          <span>模型</span>
          <input
            value={model}
            onChange={(event) => setModel(event.target.value)}
            placeholder="deepseek-chat"
            autoComplete="off"
            spellCheck={false}
          />
        </label>

        <label className="field">
          <span>API Key</span>
          <input
            type="password"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder={config ? '已保存，留空则不修改' : 'sk-...'}
            autoComplete="off"
            spellCheck={false}
          />
        </label>

        <label className="remember-row">
          <input
            type="checkbox"
            checked={remember}
            onChange={(event) => setRemember(event.target.checked)}
          />
          <span>记住这台设备（下次打开不用重新输入）</span>
        </label>

        <p className="sheet-tip">
          聊天里发照片需要模型支持图片输入（如 doubao-seed-1.6、gpt-4o）；选了不支持的模型会只回文字。
        </p>

        <p className="sheet-tip">
          请求会经本项目代理转发到你填写的接口，代理不保存 Key，但仍建议使用额度有限、可随时吊销的 Key；公共电脑上请勿勾选「记住这台设备」。
        </p>

        {error && <p className="sheet-error">{error}</p>}
        {testPassed && <p className="sheet-ok">连接正常</p>}

        <div className="sheet-actions">
          <button type="button" className="ghost-sm-btn" onClick={handleTest} disabled={testing}>
            {testing ? '测试中…' : '测试连接'}
          </button>
          <button type="button" className="primary-sm-btn" onClick={handleSave}>
            保存
          </button>
        </div>

        {config && (
          <button type="button" className="clear-key" onClick={() => onSave(null, false)}>
            清除已保存的 Key
          </button>
        )}
      </div>
    </div>
  )
}
