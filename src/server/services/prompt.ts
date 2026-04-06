import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const TEMPLATE = readFileSync(resolve(__dirname, 'system-prompt.txt'), 'utf8')

export function buildSystemPrompt(candidateName: string): string {
  const nameClause = candidateName
    ? `The candidate's name is "${candidateName}". `
    : ''
  return TEMPLATE.replace('{{nameClause}}', nameClause)
}
