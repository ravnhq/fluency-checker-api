/** Strip SRT/VTT metadata from transcript text */
export function stripSubtitleMetadata(text: string, fileName: string): string {
  const ext = fileName.split('.').pop()?.toLowerCase()
  if (ext !== 'srt' && ext !== 'vtt') return text

  return text
    .split('\n')
    .filter((line) => {
      // Remove sequence numbers (standalone digits)
      if (/^\d+$/.test(line.trim())) return false
      // Remove timestamps like "00:00:01,000 --> 00:00:04,000" or "00:00.000 --> 00:00.000"
      if (/-->/.test(line)) return false
      // Remove WEBVTT header and metadata
      if (/^WEBVTT/.test(line.trim())) return false
      if (/^NOTE/.test(line.trim())) return false
      if (/^Kind:/.test(line.trim())) return false
      if (/^Language:/.test(line.trim())) return false
      return true
    })
    .filter((line) => line.trim() !== '')
    .slice(0, 150)
    .join('\n')
}
