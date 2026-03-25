export type ModelInfo = {
  id: string // OpenRouter ID, e.g. "google/gemini-2.5-pro"
  name: string // Display name
}

export type ModelConfig = {
  model: string // OpenRouter model ID
}

export const DEFAULT_MODEL = 'google/gemini-2.5-flash'
export const DEFAULT_CONFIG: ModelConfig = { model: DEFAULT_MODEL }
