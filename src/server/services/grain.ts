import { getSetting } from '../db/repository'

export const GRAIN_API_BASE = 'https://api.grain.com/_/public-api/v2'
export const GRAIN_API_VERSION = '2025-10-31'

export async function getGrainToken(userId: string): Promise<string | null> {
  return getSetting('grain_api_token', userId)
}

export function grainHeaders(
  token: string,
  extra?: Record<string, string>,
): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    'Public-Api-Version': GRAIN_API_VERSION,
    ...extra,
  }
}

export interface ParticipantStats {
  name: string
  lines: number
  percentage: number
}

export function analyzeTranscript(text: string): {
  participation: ParticipantStats[]
} {
  const lineCounts: Record<string, number> = {}
  let totalLines = 0

  for (const line of text.split('\n')) {
    const match = line.match(/^(.+?):\s/)
    if (!match) continue
    const speaker = match[1].trim()
    lineCounts[speaker] = (lineCounts[speaker] ?? 0) + 1
    totalLines++
  }

  const participation: ParticipantStats[] = Object.entries(lineCounts)
    .map(([name, lines]) => ({
      name,
      lines,
      percentage: totalLines > 0 ? Math.round((lines / totalLines) * 100) : 0,
    }))
    .sort((a, b) => b.percentage - a.percentage)

  return { participation }
}
