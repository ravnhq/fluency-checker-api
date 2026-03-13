import { cn } from '@/lib/utils'
import type { CefrLevel } from '../types'

interface CefrBadgeProps {
  level: CefrLevel
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

const levelColors: Record<CefrLevel, string> = {
  A1: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-800',
  A2: 'bg-orange-100 text-orange-800 border-orange-200 dark:bg-orange-950 dark:text-orange-300 dark:border-orange-800',
  B1: 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950 dark:text-sky-300 dark:border-sky-800',
  B2: 'bg-indigo-100 text-indigo-800 border-indigo-200 dark:bg-indigo-950 dark:text-indigo-300 dark:border-indigo-800',
  C1: 'bg-teal-100 text-teal-800 border-teal-200 dark:bg-teal-950 dark:text-teal-300 dark:border-teal-800',
  C2: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800',
}

const sizeClasses = {
  sm: 'text-[10px] px-1.5 py-0.5',
  md: 'text-xs px-2 py-0.5',
  lg: 'text-sm px-2.5 py-1',
}

export function CefrBadge({ level, size = 'md', className }: CefrBadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center font-mono font-semibold rounded-md border tracking-wide',
        levelColors[level],
        sizeClasses[size],
        className,
      )}
    >
      {level}
    </span>
  )
}
