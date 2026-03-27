import type { ReactNode } from 'react'
import { MainNav } from './MainNav'

interface AppShellProps {
  children: ReactNode
  user?: { name: string; role?: string; avatarUrl?: string }
  onLogout?: () => void
}

export function AppShell({ children, user, onLogout }: AppShellProps) {
  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 flex flex-col">
      <MainNav user={user} onLogout={onLogout} />
      <main className="flex-1">{children}</main>
    </div>
  )
}
