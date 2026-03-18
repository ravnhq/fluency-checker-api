export interface GrainSettings {
  grain_enabled: string | null
  grain_api_token: string | null
  grain_last_verified: string | null
}

export type IntegrationStatus = 'connected' | 'disconnected' | 'error'
