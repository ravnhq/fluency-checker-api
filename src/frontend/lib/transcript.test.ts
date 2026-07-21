import { describe, it, expect } from 'vitest'
import { stripSubtitleMetadata } from './transcript'

describe('stripSubtitleMetadata', () => {
  it('passes through non-SRT/VTT files unchanged', () => {
    const text = 'Alice: Hello there.\nBob: Hi Alice.'
    expect(stripSubtitleMetadata(text, 'transcript.txt')).toBe(text)
  })

  it('strips sequence numbers and folds cue timing into an inline marker (SRT)', () => {
    const srt = [
      '1',
      '00:00:01,000 --> 00:00:04,000',
      'Hello there.',
      '',
      '2',
      '00:01:18,500 --> 00:01:20,000',
      'How are you?',
    ].join('\n')

    expect(stripSubtitleMetadata(srt, 'transcript.srt')).toBe(
      '[00:01] Hello there.\n[01:18] How are you?',
    )
  })

  it('strips WEBVTT header/metadata and folds cue timing (VTT)', () => {
    const vtt = [
      'WEBVTT',
      'Kind: captions',
      'Language: en',
      '',
      'NOTE this is a comment',
      '',
      '00:00:04.000 --> 00:00:06.000',
      'Hello there.',
    ].join('\n')

    expect(stripSubtitleMetadata(vtt, 'transcript.vtt')).toBe(
      '[00:04] Hello there.',
    )
  })

  it('only tags the first line of a multi-line cue', () => {
    const srt = [
      '1',
      '00:00:10,000 --> 00:00:15,000',
      'Hello there,',
      'nice to meet you.',
    ].join('\n')

    expect(stripSubtitleMetadata(srt, 'transcript.srt')).toBe(
      '[00:10] Hello there,\nnice to meet you.',
    )
  })

  it('caps output at 150 spoken lines, not 150 raw file lines', () => {
    const at = (totalSeconds: number) => {
      const h = Math.floor(totalSeconds / 3600)
      const m = Math.floor((totalSeconds % 3600) / 60)
      const s = totalSeconds % 60
      const pad = (n: number) => String(n).padStart(2, '0')
      return `${pad(h)}:${pad(m)}:${pad(s)}`
    }

    const cues = Array.from({ length: 200 }, (_, i) => {
      return `${i + 1}\n${at(i)},000 --> ${at(i + 1)},000\nline ${i}`
    }).join('\n\n')

    const result = stripSubtitleMetadata(cues, 'transcript.srt')
    expect(result.split('\n')).toHaveLength(150)
    expect(result.split('\n')[0]).toBe('[00:00] line 0')
  })
})
