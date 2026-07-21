/** Parse an SRT/VTT cue start time ("00:01:18,000" or "00:01:18.000") into "MM:SS". */
function toMinSec(hms: string): string {
  const [h, m, s] = hms.split(':').map(Number)
  const totalSeconds = h * 3600 + m * 60 + s
  const mm = Math.floor(totalSeconds / 60)
  const ss = totalSeconds % 60
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`
}

/**
 * Strip SRT/VTT metadata from transcript text, folding each cue's start time
 * into an inline "[MM:SS]" marker on its first line instead of discarding it
 * — mistakes[] needs real timestamps to seek to, and this matches the
 * "[MM:SS] Speaker: text" convention Grain's own exports already use.
 */
export function stripSubtitleMetadata(text: string, fileName: string): string {
  const ext = fileName.split('.').pop()?.toLowerCase()
  if (ext !== 'srt' && ext !== 'vtt') return text

  const result: string[] = []
  let pendingTimestamp: string | null = null

  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim()

    if (/^\d+$/.test(line)) continue // sequence numbers
    if (/^WEBVTT/.test(line)) continue
    if (/^NOTE/.test(line)) continue
    if (/^Kind:/.test(line)) continue
    if (/^Language:/.test(line)) continue

    const cueMatch = line.match(/(\d{2}:\d{2}:\d{2})[,.]\d{3}\s*-->/)
    if (cueMatch) {
      pendingTimestamp = toMinSec(cueMatch[1])
      continue
    }

    if (line === '') continue

    result.push(pendingTimestamp ? `[${pendingTimestamp}] ${line}` : line)
    pendingTimestamp = null // only tag the first line following a cue
  }

  return result.slice(0, 150).join('\n')
}
