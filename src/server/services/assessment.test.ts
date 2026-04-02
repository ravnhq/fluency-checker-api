import { describe, it, expect } from 'vitest'
import { extractJSON } from './assessment'

describe('extractJSON', () => {
  it('parses plain JSON', () => {
    const result = extractJSON('{"overallLevel":"B2","scores":{}}')
    expect(result).toEqual({ overallLevel: 'B2', scores: {} })
  })

  it('parses JSON wrapped in ```json fences', () => {
    const text = '```json\n{"overallLevel":"C1"}\n```'
    const result = extractJSON(text)
    expect(result).toEqual({ overallLevel: 'C1' })
  })

  it('parses JSON wrapped in plain ``` fences', () => {
    const text = '```\n{"overallLevel":"B1"}\n```'
    const result = extractJSON(text)
    expect(result).toEqual({ overallLevel: 'B1' })
  })

  it('parses JSON wrapped in <assessment> tags', () => {
    const text = '<assessment>{"overallLevel":"A2"}</assessment>'
    const result = extractJSON(text)
    expect(result).toEqual({ overallLevel: 'A2' })
  })

  it('parses JSON inside both <assessment> tags and fences', () => {
    const text =
      '<assessment>\n```json\n{"overallLevel":"C2"}\n```\n</assessment>'
    const result = extractJSON(text)
    expect(result).toEqual({ overallLevel: 'C2' })
  })

  it('throws SyntaxError on invalid JSON', () => {
    expect(() => extractJSON('not valid json')).toThrow(SyntaxError)
  })
})
