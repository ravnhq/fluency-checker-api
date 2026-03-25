import { cn } from '@/lib/utils'

interface ScoreBarProps {
  label: string
  score: number
  level: string
  className?: string
}

function getScoreColor(score: number): string {
  if (score >= 80) return 'bg-teal-500 dark:bg-teal-400'
  if (score >= 60) return 'bg-indigo-500 dark:bg-indigo-400'
  if (score >= 40) return 'bg-amber-500 dark:bg-amber-400'
  return 'bg-orange-500 dark:bg-orange-400'
}

export function ScoreBar({ label, score, level, className }: ScoreBarProps) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <div className="flex items-center justify-between text-sm">
        <span className="text-zinc-700 dark:text-zinc-300 font-medium capitalize">
          {label}
        </span>
        <div className="flex items-center gap-2">
          <span className="text-zinc-500 dark:text-zinc-400 text-xs font-mono">
            {score}/100
          </span>
          <span className="text-xs font-mono font-semibold text-zinc-900 dark:text-zinc-100 w-6 text-right">
            {level}
          </span>
        </div>
      </div>
      <div className="h-1.5 bg-zinc-100 dark:bg-zinc-800 rounded-full overflow-hidden">
        <div
          className={cn(
            'h-full rounded-full transition-all duration-500',
            getScoreColor(score),
          )}
          style={{ width: `${score}%` }}
        />
      </div>
    </div>
  )
}
