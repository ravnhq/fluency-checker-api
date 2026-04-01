import { describe, it, expect } from 'vitest'
import { detectLanguage, analyzeTranscript } from './grain'

describe('detectLanguage', () => {
  it('returns en for English-heavy text', () => {
    const text =
      'The quick brown fox is and was jumping over the fence. They have been doing this for a while.'
    expect(detectLanguage(text)).toBe('en')
  })

  it('returns es for Spanish-heavy text', () => {
    const text =
      'El perro de la casa es muy bueno. Los niños están en el parque con sus amigos.'
    expect(detectLanguage(text)).toBe('es')
  })

  it('returns unknown for empty string', () => {
    expect(detectLanguage('')).toBe('unknown')
  })

  it('returns unknown for text with no matching function words', () => {
    expect(detectLanguage('12345 xyz aaa bbb ccc')).toBe('unknown')
  })

  it('dominant language wins on mixed text', () => {
    // heavily english
    const text =
      'the the the the the is is is was were have has been will would could should and but for with this that from they their what which when where'
    expect(detectLanguage(text)).toBe('en')
  })
})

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

  it('sets language field correctly', () => {
    const text =
      'Alice: The quick brown fox is jumping and was running there.\nBob: They have been doing this for a while actually.'
    const { language } = analyzeTranscript(text)
    expect(language).toBe('en')
  })
})
