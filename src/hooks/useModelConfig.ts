import { useState } from 'react'
import { type ModelConfig, type Provider, PROVIDERS, DEFAULT_CONFIG } from '@/lib/model-config'

const STORAGE_KEY = 'el-model-config'

function load(): ModelConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_CONFIG
    const parsed = JSON.parse(raw) as ModelConfig
    // Validate that stored values still exist in our catalog
    if (!PROVIDERS[parsed.provider]) return DEFAULT_CONFIG
    const validModel = PROVIDERS[parsed.provider].models.some((m) => m.id === parsed.model)
    return validModel ? parsed : { ...parsed, model: PROVIDERS[parsed.provider].models[0].id }
  } catch {
    return DEFAULT_CONFIG
  }
}

export function useModelConfig() {
  const [config, setConfig] = useState<ModelConfig>(load)

  function setProvider(provider: Provider) {
    const model = PROVIDERS[provider].models[0].id
    const next = { provider, model }
    setConfig(next)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  }

  function setModel(model: string) {
    const next = { ...config, model }
    setConfig(next)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  }

  return { config, setProvider, setModel }
}
