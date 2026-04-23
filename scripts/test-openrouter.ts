/**
 * Smoke-test for OpenRouter connectivity.
 * Reads OPENROUTER_API_KEY from the environment (use --env-file=.env with tsx).
 *
 * Usage:
 *   tsx --env-file=.env scripts/test-openrouter.ts
 *   tsx --env-file=.env scripts/test-openrouter.ts google/gemini-2.5-flash
 */
import { generateText } from 'ai'
import { createOpenRouter } from '@openrouter/ai-sdk-provider'
import { env } from '../src/server/config/env.js'

const model = process.argv[2] ?? 'google/gemini-2.0-flash-001'

console.log(`\nOpenRouter smoke test`)
console.log(`  model : ${model}`)
console.log(`  key   : ${env.OPENROUTER_API_KEY.slice(0, 8)}…\n`)

const openrouter = createOpenRouter({ apiKey: env.OPENROUTER_API_KEY })

try {
  const { text, usage } = await generateText({
    model: openrouter(model),
    messages: [{ role: 'user', content: 'Reply with the single word: ok' }],
  })

  console.log(`✓ Response : "${text.trim()}"`)
  console.log(
    `  Tokens   : ${usage.inputTokens} in / ${usage.outputTokens} out`,
  )
  process.exit(0)
} catch (err) {
  const responseBody = (err as Record<string, unknown>).responseBody
  console.error(
    `✗ Failed   : ${err instanceof Error ? err.message : String(err)}`,
  )
  if (responseBody) console.error(`  Body     : ${String(responseBody)}`)
  process.exit(1)
}
