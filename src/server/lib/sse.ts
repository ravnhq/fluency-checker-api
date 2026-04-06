import type { streamSSE } from 'hono/streaming'

export type SSEStream = Parameters<Parameters<typeof streamSSE>[1]>[0]

export async function dbg(stream: SSEStream, message: string) {
  const ts = new Date().toISOString().slice(11, 23) // HH:MM:SS.mmm
  console.log(`[debug] ${ts} ${message}`)
  await stream.writeSSE({
    data: JSON.stringify({ stage: 'debug', message: `[${ts}] ${message}` }),
  })
}
