import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'

type Props = {
  transcript: string
  assessment: string
  provider: string
  model: string
  candidateName: string
}

const CEFR_COLORS: Record<string, string> = {
  A1: 'bg-red-100 text-red-700 border-red-200',
  A2: 'bg-orange-100 text-orange-700 border-orange-200',
  B1: 'bg-yellow-100 text-yellow-700 border-yellow-200',
  B2: 'bg-blue-100 text-blue-700 border-blue-200',
  C1: 'bg-green-100 text-green-700 border-green-200',
  C2: 'bg-purple-100 text-purple-700 border-purple-200',
}

function extractCefrLevel(assessment: string): string | null {
  const match = assessment.match(/\b(A1|A2|B1|B2|C1|C2)\b/)
  return match ? match[1] : null
}

function renderMarkdown(text: string) {
  const lines = text.split('\n')
  return lines.map((line, i) => {
    const trimmed = line.trim()
    if (!trimmed) return <br key={i} />

    const rendered = trimmed.split(/(\*\*[^*]+\*\*)/).map((part, j) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return <strong key={j}>{part.slice(2, -2)}</strong>
      }
      return part
    })

    return (
      <p key={i} className="mb-2 leading-relaxed">
        {rendered}
      </p>
    )
  })
}

export function AssessmentResult({ transcript, assessment, provider, model, candidateName }: Props) {
  const level = extractCefrLevel(assessment)
  const levelColor = level ? (CEFR_COLORS[level] ?? '') : ''

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <CardTitle>Assessment</CardTitle>
              {candidateName && (
                <p className="text-sm text-muted-foreground mt-0.5">{candidateName}</p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
                {provider} / {model}
              </Badge>
              {level && (
                <Badge className={`border text-sm font-bold ${levelColor}`} variant="outline">
                  CEFR {level}
                </Badge>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="text-sm">{renderMarkdown(assessment)}</CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-medium text-muted-foreground">Transcript</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm leading-relaxed text-muted-foreground italic">"{transcript}"</p>
        </CardContent>
      </Card>
    </div>
  )
}
