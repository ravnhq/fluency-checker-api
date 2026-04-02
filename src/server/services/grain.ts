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

// Common function words for language detection
const SPANISH_WORDS = new Set([
  'de',
  'el',
  'la',
  'los',
  'las',
  'que',
  'en',
  'un',
  'una',
  'es',
  'por',
  'con',
  'para',
  'como',
  'pero',
  'su',
  'al',
  'del',
  'se',
  'lo',
  'más',
  'ya',
  'fue',
  'han',
  'muy',
  'también',
  'puede',
  'tiene',
  'este',
  'esta',
  'hay',
  'ser',
  'todo',
  'está',
  'nos',
  'cuando',
  'sobre',
  'entre',
  'después',
  'sin',
  'desde',
  'son',
  'bien',
  'tengo',
  'vamos',
  'creo',
  'sí',
  'aquí',
  'porque',
  'estamos',
  'entonces',
  'eso',
  'algo',
  'bueno',
  'donde',
  'hacer',
  'había',
  'hemos',
  'hasta',
  'otro',
  'otra',
  'todos',
])

const ENGLISH_WORDS = new Set([
  'the',
  'is',
  'are',
  'was',
  'were',
  'have',
  'has',
  'been',
  'will',
  'would',
  'could',
  'should',
  'can',
  'do',
  'does',
  'did',
  'not',
  'and',
  'but',
  'for',
  'with',
  'this',
  'that',
  'from',
  'they',
  'their',
  'what',
  'which',
  'when',
  'where',
  'how',
  'there',
  'about',
  'just',
  'think',
  'know',
  'going',
  'right',
  'yeah',
  'okay',
  'actually',
  'really',
  'something',
  'because',
  'before',
  'after',
  'also',
  'very',
])

export function detectLanguage(text: string): string {
  const words = text.toLowerCase().match(/\b[a-záéíóúñü]+\b/g) ?? []
  let esCount = 0
  let enCount = 0
  for (const w of words) {
    if (SPANISH_WORDS.has(w)) esCount++
    if (ENGLISH_WORDS.has(w)) enCount++
  }
  if (esCount === 0 && enCount === 0) return 'unknown'
  if (esCount > enCount * 1.2) return 'es'
  if (enCount > esCount * 1.2) return 'en'
  return esCount > enCount ? 'es' : 'en'
}

export interface ParticipantStats {
  name: string
  lines: number
  percentage: number
}

export function analyzeTranscript(text: string): {
  language: string
  participation: ParticipantStats[]
} {
  const language = detectLanguage(text)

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

  return { language, participation }
}
