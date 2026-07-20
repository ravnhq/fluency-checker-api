/** Strip dangerous characters and length-limit a user-supplied file name. */
export function sanitizeFileName(raw: string): string {
  const lastDot = raw.lastIndexOf('.')
  const lastSlash = Math.max(raw.lastIndexOf('/'), raw.lastIndexOf('\\'))
  // Only treat as an extension if the dot comes after the last path separator
  const dotIsExtension = lastDot > lastSlash && lastDot > 0

  const rawBase = dotIsExtension ? raw.slice(0, lastDot) : raw
  const rawExt = dotIsExtension ? raw.slice(lastDot + 1) : ''

  const ext = rawExt
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 10)
  // Dots are intentionally excluded from the base allowlist to prevent path traversal
  const base = rawBase.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || 'file'

  return ext ? `${base}.${ext}` : base
}
