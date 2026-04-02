import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { validateEnv } from './env'

const REQUIRED_VARS = [
  'DATABASE_URL',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'OPENROUTER_API_KEY',
  'R2_ACCOUNT_ID',
  'R2_BUCKET',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
]

const saved: Record<string, string | undefined> = {}

beforeEach(() => {
  for (const key of REQUIRED_VARS) {
    saved[key] = process.env[key]
  }
})

afterEach(() => {
  for (const key of REQUIRED_VARS) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
})

describe('validateEnv', () => {
  it('does not throw when all required vars are set', () => {
    for (const key of REQUIRED_VARS) process.env[key] = 'test-value'
    expect(() => validateEnv()).not.toThrow()
  })

  it('throws when a required var is missing', () => {
    for (const key of REQUIRED_VARS) process.env[key] = 'test-value'
    delete process.env['OPENROUTER_API_KEY']

    expect(() => validateEnv()).toThrow(
      /Missing required environment variables/,
    )
    expect(() => validateEnv()).toThrow(/OPENROUTER_API_KEY/)
  })

  it('lists all missing vars in the error message', () => {
    for (const key of REQUIRED_VARS) process.env[key] = 'test-value'
    delete process.env['R2_BUCKET']
    delete process.env['R2_ACCESS_KEY_ID']

    expect(() => validateEnv()).toThrow(/R2_BUCKET/)
    expect(() => validateEnv()).toThrow(/R2_ACCESS_KEY_ID/)
  })

  it('includes a hint to check .env file', () => {
    for (const key of REQUIRED_VARS) process.env[key] = 'test-value'
    delete process.env['GOOGLE_CLIENT_ID']

    expect(() => validateEnv()).toThrow(/Check your .env file/)
  })
})
