import { describe, it, expect } from 'vitest'
import { analyzeTranscript } from './grain'

describe('analyzeTranscript', () => {
  it('returns 100% for a single speaker', () => {
    const text = 'Alice: Hello.\nAlice: How are you?\nAlice: I am fine.'
    const { participation } = analyzeTranscript(text)
    expect(participation).toHaveLength(1)
    expect(participation[0].name).toBe('Alice')
    expect(participation[0].percentage).toBe(100)
  })

  it('calculates correct percentages for two speakers 3/1 split', () => {
    const text =
      'Alice: Hi.\nAlice: How are you?\nAlice: Tell me about yourself.\nBob: I am a developer.'
    const { participation } = analyzeTranscript(text)
    expect(participation).toHaveLength(2)
    const alice = participation.find((p) => p.name === 'Alice')!
    const bob = participation.find((p) => p.name === 'Bob')!
    expect(alice.percentage).toBe(75)
    expect(bob.percentage).toBe(25)
  })

  it('returns empty participation for text with no Speaker: lines', () => {
    const text = 'Just some plain text without speaker labels.'
    const { participation } = analyzeTranscript(text)
    expect(participation).toHaveLength(0)
  })
})
