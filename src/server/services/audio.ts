import ffmpegStatic from 'ffmpeg-static'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { createWriteStream } from 'node:fs'
import { readFile, unlink, writeFile } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { formatBytes } from '../../frontend/lib/format'
import { getObjectStream } from './r2'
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

    createInterface({ input: proc.stderr! }).on('line', (line) => {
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
 * Stream a recording from R2 and extract audio.
 * - Audio files: stream → collect chunks → return Uint8Array
 * - Video files: stream → temp file → ffmpeg → read MP3
 */
export async function extractAudioFromR2(
  objectKey: string,
  contentType: string,
  stream: SSEStream,
  log: (msg: string) => Promise<void>,
): Promise<Uint8Array> {
  const r2Stream = await getObjectStream(objectKey)

  if (!VIDEO_TYPES.has(contentType)) {
    await log('audio file from R2 — skipping ffmpeg extraction')
    const t0 = Date.now()
    const chunks: Buffer[] = []
    for await (const chunk of r2Stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    }
    const buffer = Buffer.concat(chunks)
    await log(
      `loaded ${formatBytes(buffer.byteLength)} from R2 in ${Date.now() - t0}ms`,
    )
    return new Uint8Array(buffer)
  }

  await stream.writeSSE({ data: JSON.stringify({ stage: 'extracting_audio' }) })

  const uuid = randomUUID()
  const inputPath = join(tmpdir(), `${uuid}-input`)
  const outputPath = join(tmpdir(), `${uuid}-output.mp3`)

  try {
    await log(`streaming video from R2 to disk: ${inputPath}`)
    const t0 = Date.now()
    await pipeline(r2Stream, createWriteStream(inputPath))
    const inputBuffer = await readFile(inputPath)
    await log(
      `wrote ${formatBytes(inputBuffer.byteLength)} in ${Date.now() - t0}ms`,
    )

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
