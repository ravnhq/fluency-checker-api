import { describe, it, expect, vi, afterEach } from 'vitest'
import { Readable, PassThrough } from 'node:stream'
import { EventEmitter } from 'node:events'

import { extractAudioFromR2 } from './audio'
import { getObjectStream } from './r2'

const { mockSpawn } = vi.hoisted(() => ({ mockSpawn: vi.fn() }))

vi.mock('./r2', () => ({
  getObjectStream: vi.fn(),
}))

vi.mock('ffmpeg-static', () => ({ default: '/usr/bin/ffmpeg' }))

vi.mock('node:child_process', () => ({
  spawn: mockSpawn,
}))

const mockedGetObjectStream = vi.mocked(getObjectStream)

function makeSSEStream() {
  return { writeSSE: vi.fn().mockResolvedValue(undefined) }
}

function makeLog() {
  return vi.fn().mockResolvedValue(undefined)
}

function makeReadable(bytes: Uint8Array): Readable {
  return Readable.from([Buffer.from(bytes)])
}

afterEach(() => {
  vi.clearAllMocks()
})

describe('extractAudioFromR2 — audio content type', () => {
  it('writes to disk and returns the bytes without invoking ffmpeg', async () => {
    const expected = new Uint8Array([1, 2, 3, 4])
    mockedGetObjectStream.mockResolvedValue(makeReadable(expected) as never)

    const result = await extractAudioFromR2(
      'recordings/user/uuid/clip.mp3',
      'audio/mpeg',
      makeSSEStream() as never,
      makeLog(),
    )

    expect(result).toBeInstanceOf(Uint8Array)
    expect(result).toEqual(expected)
    expect(mockSpawn).not.toHaveBeenCalled()
  })

  it('does not emit extracting_audio SSE event for audio files', async () => {
    const stream = makeSSEStream()
    mockedGetObjectStream.mockResolvedValue(
      makeReadable(new Uint8Array([0])) as never,
    )

    await extractAudioFromR2(
      'recordings/user/uuid/clip.wav',
      'audio/wav',
      stream as never,
      makeLog(),
    )

    expect(stream.writeSSE).not.toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.stringContaining('extracting_audio'),
      }),
    )
  })
})

describe('extractAudioFromR2 — video content type', () => {
  function setupFfmpegMock(outputBytes: Uint8Array) {
    mockSpawn.mockImplementation((_bin: string, args: string[]) => {
      const outputPath = args[args.length - 1]
      const proc = new EventEmitter() as EventEmitter & { stderr: PassThrough }
      proc.stderr = new PassThrough()
      proc.stderr.end() // no stderr output

      setImmediate(async () => {
        const { writeFile } = await import('node:fs/promises')
        await writeFile(outputPath, outputBytes)
        proc.emit('close', 0)
      })

      return proc
    })
  }

  it('emits extracting_audio SSE event for video files', async () => {
    setupFfmpegMock(new Uint8Array([10, 20, 30]))
    mockedGetObjectStream.mockResolvedValue(
      makeReadable(new Uint8Array([0])) as never,
    )
    const stream = makeSSEStream()

    await extractAudioFromR2(
      'recordings/user/uuid/interview.mp4',
      'video/mp4',
      stream as never,
      makeLog(),
    )

    expect(stream.writeSSE).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.stringContaining('extracting_audio'),
      }),
    )
  })

  it('returns ffmpeg output bytes for video files', async () => {
    const ffmpegOutput = new Uint8Array([10, 20, 30])
    setupFfmpegMock(ffmpegOutput)
    mockedGetObjectStream.mockResolvedValue(
      makeReadable(new Uint8Array([0])) as never,
    )

    const result = await extractAudioFromR2(
      'recordings/user/uuid/interview.mp4',
      'video/mp4',
      makeSSEStream() as never,
      makeLog(),
    )

    expect(result).toBeInstanceOf(Uint8Array)
    expect(result).toEqual(ffmpegOutput)
    expect(mockSpawn).toHaveBeenCalledOnce()
  })
})
