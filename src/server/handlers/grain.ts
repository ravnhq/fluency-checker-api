import type { Context } from 'hono'
import { HTTPException } from 'hono/http-exception'
import {
  getGrainToken,
  grainHeaders,
  analyzeTranscript,
  GRAIN_API_BASE,
} from '../services/grain'
import type { HonoEnv } from '../types/index'

export async function handleListRecordings(
  c: Context<HonoEnv>,
): Promise<Response> {
  const user = c.get('user')
  const token = await getGrainToken(user.id)
  if (!token) {
    throw new HTTPException(400, {
      message: 'Grain is not configured. Add an API token in Settings.',
    })
  }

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
}

export async function handleGetTranscript(
  c: Context<HonoEnv>,
): Promise<Response> {
  const user = c.get('user')
  const token = await getGrainToken(user.id)
  if (!token) {
    throw new HTTPException(400, {
      message: 'Grain is not configured. Add an API token in Settings.',
    })
  }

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
}

export async function handleGetDownload(
  c: Context<HonoEnv>,
): Promise<Response> {
  const user = c.get('user')
  const token = await getGrainToken(user.id)
  if (!token) {
    throw new HTTPException(400, {
      message: 'Grain is not configured. Add an API token in Settings.',
    })
  }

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

  return new Response(res.body, { headers: c.res.headers })
}

export async function handleGetAnalysis(
  c: Context<HonoEnv>,
): Promise<Response> {
  const user = c.get('user')
  const token = await getGrainToken(user.id)
  if (!token) {
    throw new HTTPException(400, {
      message: 'Grain is not configured. Add an API token in Settings.',
    })
  }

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
}
