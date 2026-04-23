import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))

const SINGLE_TEMPLATE = readFileSync(
  resolve(__dirname, 'system-prompt.txt'),
  'utf8',
)
const DELIVERY_TEMPLATE = readFileSync(
  resolve(__dirname, 'system-prompt-delivery.txt'),
  'utf8',
)
const CONTENT_TEMPLATE = readFileSync(
  resolve(__dirname, 'system-prompt-content.txt'),
  'utf8',
)

function inject(template: string, candidateName: string): string {
  const nameClause = candidateName
    ? `The candidate's name is "${candidateName}". `
    : ''
  return template.replace('{{nameClause}}', nameClause)
}

/** Single-call prompt — all 9 dimensions, audio + transcript. */
export function buildSystemPrompt(candidateName: string): string {
  return inject(SINGLE_TEMPLATE, candidateName)
}

/** Dual-call, call 1 — delivery dimensions only (pronunciation, fluency, accent, interaction). Audio only, no transcript. */
export function buildDeliveryPrompt(candidateName: string): string {
  return inject(DELIVERY_TEMPLATE, candidateName)
}

/** Dual-call, call 2 — content dimensions only (vocabulary, grammar, coherence, pragmatics, taskAchievement). Transcript-primary. */
export function buildContentPrompt(candidateName: string): string {
  return inject(CONTENT_TEMPLATE, candidateName)
}
