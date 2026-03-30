import { describe, it, expect } from 'vitest'
import { buildSystemPrompt } from './prompt'

describe('buildSystemPrompt', () => {
  it('returns a non-empty string', () => {
    const result = buildSystemPrompt('Alice')
    expect(typeof result).toBe('string')
    expect(result.length).toBeGreaterThan(0)
  })

  it('includes candidate name when provided', () => {
    const result = buildSystemPrompt('John Smith')
    expect(result).toContain('John Smith')
  })

  it('omits name clause when name is empty string', () => {
    const result = buildSystemPrompt('')
    expect(result).not.toContain('The candidate')
    // still returns a valid non-empty prompt
    expect(result.length).toBeGreaterThan(0)
  })
})
