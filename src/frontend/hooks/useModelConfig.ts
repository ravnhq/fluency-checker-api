import { useState } from 'react'
import { DEFAULT_CONFIG } from '@/lib/model-config'
import type { ModelConfig } from '@/lib/model-config'

const STORAGE_KEY = 'el-model-config'

function load(): ModelConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_CONFIG
    const parsed = JSON.parse(raw)
    // Migration: old format had { provider, model } — reset to default
    if ('provider' in parsed) return DEFAULT_CONFIG
    if (typeof parsed.model !== 'string' || !parsed.model) return DEFAULT_CONFIG
    return { model: parsed.model }
  } catch {
    return DEFAULT_CONFIG
  }
}

export function useModelConfig() {
  const [config, setConfig] = useState<ModelConfig>(load)

  function setModel(model: string) {
    const next = { model }
    setConfig(next)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  }

  return { config, setModel }
}
