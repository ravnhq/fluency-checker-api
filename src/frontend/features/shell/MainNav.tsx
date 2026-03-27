import { useState } from 'react'
import { Menu, Languages } from 'lucide-react'
import { Link, useRouterState } from '@tanstack/react-router'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetTrigger,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { UserMenu } from './UserMenu'

interface NavigationItem {
  label: string
  href: '/dashboard' | '/assessments' | '/candidates' | '/settings'
}

const NAV_ITEMS: NavigationItem[] = [
  { label: 'Dashboard', href: '/dashboard' },
  { label: 'Assessments', href: '/assessments' },
  { label: 'Candidates', href: '/candidates' },
  { label: 'Settings', href: '/settings' },
]

interface MainNavProps {
  user?: {
    name: string
    role?: string
    avatarUrl?: string
  }
  onLogout?: () => void
}

export function MainNav({ user, onLogout }: MainNavProps) {
  const [mobileOpen, setMobileOpen] = useState(false)
  const routerState = useRouterState()
  const currentPath = routerState.location.pathname

  return (
    <header className="sticky top-0 z-30 h-14 border-b border-zinc-200 dark:border-zinc-800 bg-white/80 dark:bg-zinc-950/80 backdrop-blur-sm">
      <div className="h-full px-4 sm:px-6 flex items-center justify-between">
        <Link
          to="/assessments"
          className="flex items-center gap-2 text-zinc-900 dark:text-zinc-100 hover:opacity-80 transition-opacity no-underline"
        >
          <div className="w-7 h-7 rounded-lg bg-indigo-600 dark:bg-indigo-500 flex items-center justify-center">
            <Languages className="w-4 h-4 text-white" strokeWidth={2} />
          </div>
          <span className="text-base font-semibold tracking-tight">Fluent</span>
        </Link>

        <nav className="hidden md:flex items-center gap-1">
          {NAV_ITEMS.map((item) => {
            const isActive = currentPath === item.href
            return (
              <Link
                key={item.href}
                to={item.href}
                className={cn(
                  'px-3 py-1.5 rounded-md text-sm font-medium transition-colors no-underline',
                  isActive
                    ? 'text-indigo-700 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800',
                )}
              >
                {item.label}
              </Link>
            )
          })}
        </nav>

        <div className="hidden md:flex items-center">
          <UserMenu user={user} onLogout={onLogout} />
        </div>

        <div className="md:hidden">
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="w-8 h-8 text-zinc-600 dark:text-zinc-400"
              >
                <Menu className="w-5 h-5" strokeWidth={1.5} />
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-72">
              <SheetHeader>
                <SheetTitle className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-md bg-indigo-600 dark:bg-indigo-500 flex items-center justify-center">
                    <Languages
                      className="w-3.5 h-3.5 text-white"
                      strokeWidth={2}
                    />
                  </div>
                  Fluent
                </SheetTitle>
              </SheetHeader>
              <nav className="flex flex-col gap-1 px-4 pt-2">
                {NAV_ITEMS.map((item) => {
                  const isActive = currentPath === item.href
                  return (
                    <Link
                      key={item.href}
                      to={item.href}
                      onClick={() => setMobileOpen(false)}
                      className={cn(
                        'px-3 py-2 rounded-md text-sm font-medium text-left transition-colors no-underline',
                        isActive
                          ? 'text-indigo-700 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950'
                          : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800',
                      )}
                    >
                      {item.label}
                    </Link>
                  )
                })}
              </nav>
              {user && (
                <div className="mt-auto border-t border-zinc-200 dark:border-zinc-800 px-4 py-4">
                  <div className="mb-3">
                    <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                      {user.name}
                    </p>
                    {user.role && (
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        {user.role}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-col gap-1">
                    <button
                      onClick={() => {
                        onLogout?.()
                        setMobileOpen(false)
                      }}
                      className="px-3 py-2 rounded-md text-sm text-left text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 transition-colors"
                    >
                      Log out
                    </button>
                  </div>
                </div>
              )}
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  )
}
