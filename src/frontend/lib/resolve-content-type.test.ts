import { describe, it, expect } from 'vitest'
import { resolveContentType } from './resolve-content-type'

function makeFile(name: string, type: string): File {
  return new File([], name, { type })
}

describe('resolveContentType', () => {
  it('returns file.type when it is a valid audio MIME', () => {
    expect(resolveContentType(makeFile('recording.mp3', 'audio/mpeg'))).toBe(
      'audio/mpeg',
    )
  })

  it('returns file.type when it is a valid video MIME', () => {
    expect(resolveContentType(makeFile('interview.mp4', 'video/mp4'))).toBe(
      'video/mp4',
    )
  })

  it('falls back to extension when file.type is empty — mp3', () => {
    expect(resolveContentType(makeFile('recording.mp3', ''))).toBe('audio/mpeg')
  })

  it('falls back to extension when file.type is empty — mp4', () => {
    expect(resolveContentType(makeFile('interview.mp4', ''))).toBe('video/mp4')
  })

  it('falls back to extension when file.type is empty — mov', () => {
    expect(resolveContentType(makeFile('clip.mov', ''))).toBe('video/quicktime')
  })

  it('falls back to extension when file.type is empty — wav', () => {
    expect(resolveContentType(makeFile('audio.wav', ''))).toBe('audio/wav')
  })

  it('returns empty string for unknown extension with empty file.type', () => {
    expect(resolveContentType(makeFile('document.txt', ''))).toBe('')
  })

  it('returns empty string when both file.type is empty and no extension', () => {
    expect(resolveContentType(makeFile('noextension', ''))).toBe('')
  })
})
