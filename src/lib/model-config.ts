export type Provider = 'openai' | 'google'

export type ModelOption = {
  id: string
  label: string
}

export type ProviderConfig = {
  label: string
  models: ModelOption[]
  /** Google Gemini handles audio natively — no separate transcription step */
  nativeAudio: boolean
}

export const PROVIDERS: Record<Provider, ProviderConfig> = {
  openai: {
    label: 'OpenAI',
    nativeAudio: false,
    models: [
      { id: 'gpt-4.1', label: 'GPT-4.1' },
      { id: 'gpt-4.1-mini', label: 'GPT-4.1 mini' },
      { id: 'gpt-4.1-nano', label: 'GPT-4.1 nano' },
      { id: 'gpt-4o', label: 'GPT-4o' },
      { id: 'gpt-4o-mini', label: 'GPT-4o mini' },
      { id: 'o3', label: 'o3' },
      { id: 'o4-mini', label: 'o4-mini' },
    ],
  },
  google: {
    label: 'Google',
    nativeAudio: true,
    models: [
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
      { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite' },
      { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' },
    ],
  },
}

export type ModelConfig = {
  provider: Provider
  model: string
}

export const DEFAULT_CONFIG: ModelConfig = {
  provider: 'openai',
  model: 'gpt-4.1',
}
