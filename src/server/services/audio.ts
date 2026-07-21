import ffmpegStatic from 'ffmpeg-static'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { createWriteStream } from 'node:fs'
import { readFile, unlink, writeFile, stat } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Readable } from 'node:stream'
import { formatBytes } from '../../frontend/lib/format'
import { getObjectStream } from './r2'
import { getObjectStream as getGcsObjectStream } from './gcs'
import type { SSEStream } from '../lib/sse'

export const VIDEO_TYPES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/x-matroska',
  'video/webm',
  'video/avi',
  'video/x-msvideo',
])

async function runFfmpeg(
  inputPath: string,
  outputPath: string,
): Promise<{ durationMs: number; stderr: string[] }> {
  const t0 = Date.now()
  const stderrLines: string[] = []

  await new Promise<void>((resolve, reject) => {
    const proc = spawn(ffmpegStatic!, [
      '-i',
      inputPath,
      '-vn',
      '-acodec',
      'libmp3lame',
      '-ar',
      '16000',
      '-ac',
      '1',
      '-y',
      outputPath,
    ])

    createInterface({ input: proc.stderr }).on('line', (line) => {
      if (line.trim()) stderrLines.push(line)
    })

    proc.on('close', (code) => {
      if (code === 0) resolve()
      else
        reject(
          new Error(
            `ffmpeg exited with code ${code}\n${stderrLines.slice(-5).join('\n')}`,
          ),
        )
    })
    proc.on('error', reject)
  })

  return { durationMs: Date.now() - t0, stderr: stderrLines }
}

export async function extractAudioFromVideo(
  file: File,
  stream: SSEStream,
  log: (msg: string) => Promise<void>,
): Promise<Uint8Array> {
  if (!VIDEO_TYPES.has(file.type)) {
    await log('audio file — skipping ffmpeg extraction')
    const t0 = Date.now()
    const buffer = await file.arrayBuffer()
    await log(
      `loaded ${formatBytes(buffer.byteLength)} in ${Date.now() - t0}ms`,
    )
    return new Uint8Array(buffer)
  }

  await stream.writeSSE({ data: JSON.stringify({ stage: 'extracting_audio' }) })

  const uuid = randomUUID()
  const inputPath = join(tmpdir(), `${uuid}-input`)
  const outputPath = join(tmpdir(), `${uuid}-output.mp3`)

  try {
    await log(`writing video to disk: ${inputPath}`)
    const t0 = Date.now()
    const buffer = await file.arrayBuffer()
    await writeFile(inputPath, new Uint8Array(buffer))
    await log(`wrote ${formatBytes(buffer.byteLength)} in ${Date.now() - t0}ms`)

    await log('running ffmpeg (mono 16 kHz mp3)…')
    const { durationMs, stderr } = await runFfmpeg(inputPath, outputPath)

    for (const line of stderr) {
      await log(`[ffmpeg] ${line}`)
    }
    await log(`ffmpeg done in ${durationMs}ms — ${stderr.length} lines`)

    const t2 = Date.now()
    const audioBuffer = await readFile(outputPath)
    await log(
      `audio output: ${formatBytes(audioBuffer.byteLength)} read in ${Date.now() - t2}ms`,
    )
    return new Uint8Array(audioBuffer)
  } finally {
    await unlink(inputPath).catch((e: Error) =>
      console.warn(`[cleanup] failed to remove ${inputPath}:`, e.message),
    )
    await unlink(outputPath).catch((e: Error) =>
      console.warn(`[cleanup] failed to remove ${outputPath}:`, e.message),
    )
  }
}

/**
 * Stream a recording from object storage and extract audio. Both audio and
 * video are written to a temp file first to avoid buffering large files in
 * heap memory.
 * - Audio files: stream → temp file → read back as Uint8Array
 * - Video files: stream → temp file → ffmpeg → read MP3
 *
 * Storage-agnostic — takes a stream fetcher so the R2 (interactive product)
 * and GCS (external API) paths share this logic without duplicating it.
 */
async function extractAudioFromObjectStream(
  fetchStream: () => Promise<Readable>,
  contentType: string,
  stream: SSEStream,
  log: (msg: string) => Promise<void>,
  sourceLabel: string,
): Promise<Uint8Array> {
  const isVideo = VIDEO_TYPES.has(contentType)

  if (isVideo) {
    await stream.writeSSE({
      data: JSON.stringify({ stage: 'extracting_audio' }),
    })
  }

  const uuid = randomUUID()
  const inputPath = join(tmpdir(), `${uuid}-input`)
  const outputPath = join(tmpdir(), `${uuid}-output.mp3`)

  try {
    await log(`streaming from ${sourceLabel} to disk: ${inputPath}`)
    const t0 = Date.now()
    const objectStream = await fetchStream()
    await pipeline(objectStream, createWriteFile(inputPath))
    const { size } = await stat(inputPath)
    await log(`wrote ${formatBytes(size)} in ${Date.now() - t0}ms`)

    if (!isVideo) {
      await log('audio file — skipping ffmpeg extraction')
      return new Uint8Array(await readFile(inputPath))
    }

    await log('running ffmpeg (mono 16 kHz mp3)…')
    const { durationMs, stderr } = await runFfmpeg(inputPath, outputPath)

    for (const line of stderr) {
      await log(`[ffmpeg] ${line}`)
    }
    await log(`ffmpeg done in ${durationMs}ms — ${stderr.length} lines`)

    const t2 = Date.now()
    const audioBuffer = await readFile(outputPath)
    await log(
      `audio output: ${formatBytes(audioBuffer.byteLength)} read in ${Date.now() - t2}ms`,
    )
    return new Uint8Array(audioBuffer)
  } finally {
    await unlink(inputPath).catch((e: Error) =>
      console.warn(`[cleanup] failed to remove ${inputPath}:`, e.message),
    )
    if (isVideo) {
      await unlink(outputPath).catch((e: Error) =>
        console.warn(`[cleanup] failed to remove ${outputPath}:`, e.message),
      )
    }
  }
}

/** Interactive product's storage — Cloudflare R2. */
export async function extractAudioFromR2(
  objectKey: string,
  contentType: string,
  stream: SSEStream,
  log: (msg: string) => Promise<void>,
): Promise<Uint8Array> {
  return extractAudioFromObjectStream(
    () => getObjectStream(objectKey),
    contentType,
    stream,
    log,
    'R2',
  )
}

/** External API's storage — GCS (or fake-gcs-server for local dev). */
export async function extractAudioFromGCS(
  objectKey: string,
  contentType: string,
  stream: SSEStream,
  log: (msg: string) => Promise<void>,
): Promise<Uint8Array> {
  return extractAudioFromObjectStream(
    () => getGcsObjectStream(objectKey),
    contentType,
    stream,
    log,
    'GCS',
  )
}

function createWriteFile(path: string) {
  return createWriteStream(path)
}
