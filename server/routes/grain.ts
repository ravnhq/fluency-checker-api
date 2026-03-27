import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { getSetting } from '../db/repository'
import type { HonoEnv } from '../lib/types'

const GRAIN_API_BASE = 'https://api.grain.com/_/public-api/v2'
const GRAIN_API_VERSION = '2025-10-31'

const app = new Hono<HonoEnv>()

async function getGrainToken(userId: string): Promise<string> {
  const token = await getSetting('grain_api_token', userId)
  if (!token) {
    throw new HTTPException(400, {
      message: 'Grain is not configured. Add an API token in Settings.',
    })
  }
  return token
}

function grainHeaders(
  token: string,
  extra?: Record<string, string>,
): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    'Public-Api-Version': GRAIN_API_VERSION,
    ...extra,
  }
}

/** POST /grain/recordings — list recordings (proxies Grain public API) */
app.post('/grain/recordings', async (c) => {
  const user = c.get('user')
  const token = await getGrainToken(user.id)
  const body = await c.req
    .json<{
      cursor?: string
      filter?: Record<string, unknown>
      include?: Record<string, unknown>
    }>()
    .catch(() => ({}))

  const res = await fetch(`${GRAIN_API_BASE}/recordings`, {
    method: 'POST',
    headers: grainHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
  })

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new HTTPException(res.status as 400, {
      message: `Grain API error ${res.status}: ${text}`,
    })
  }

  const data = await res.json()
  return c.json(data)
})

/** GET /grain/recordings/:id/transcript — fetch plain-text transcript */
app.get('/grain/recordings/:id/transcript', async (c) => {
  const user = c.get('user')
  const token = await getGrainToken(user.id)
  const id = c.req.param('id')

  const res = await fetch(`${GRAIN_API_BASE}/recordings/${id}/transcript.txt`, {
    headers: grainHeaders(token),
  })

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new HTTPException(res.status as 400, {
      message: `Grain API error ${res.status}: ${text}`,
    })
  }

  const text = await res.text()
  return c.text(text)
})

/** GET /grain/recordings/:id/download — stream recording file */
app.get('/grain/recordings/:id/download', async (c) => {
  const user = c.get('user')
  const token = await getGrainToken(user.id)
  const id = c.req.param('id')

  const res = await fetch(`${GRAIN_API_BASE}/recordings/${id}/download`, {
    headers: grainHeaders(token),
  })

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new HTTPException(res.status as 400, {
      message: `Grain API error ${res.status}: ${text}`,
    })
  }

  const contentType =
    res.headers.get('content-type') ?? 'application/octet-stream'
  c.header('Content-Type', contentType)

  const contentDisposition = res.headers.get('content-disposition')
  if (contentDisposition) {
    c.header('Content-Disposition', contentDisposition)
  }

  if (!res.body) {
    throw new HTTPException(502, { message: 'No response body from Grain' })
  }

  return new Response(res.body, {
    headers: c.res.headers,
  })
})

// ── Transcript analysis ──────────────────────────────────────────────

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
  'been',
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

function detectLanguage(text: string): string {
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
  // Mixed — return the dominant one
  return esCount > enCount ? 'es' : 'en'
}

interface ParticipantStats {
  name: string
  lines: number
  percentage: number
}

function analyzeTranscript(text: string): {
  language: string
  participation: ParticipantStats[]
} {
  const language = detectLanguage(text)

  // Parse "Speaker: text" lines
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

/** GET /grain/recordings/:id/analysis — analyze transcript for language + participation */
app.get('/grain/recordings/:id/analysis', async (c) => {
  const user = c.get('user')
  const token = await getGrainToken(user.id)
  const id = c.req.param('id')

  const res = await fetch(`${GRAIN_API_BASE}/recordings/${id}/transcript.txt`, {
    headers: grainHeaders(token),
  })

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new HTTPException(res.status as 400, {
      message: `Grain API error ${res.status}: ${text}`,
    })
  }

  const transcript = await res.text()
  const analysis = analyzeTranscript(transcript)
  return c.json(analysis)
})

export default app
