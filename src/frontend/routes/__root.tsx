import {
  Outlet,
  createRootRouteWithContext,
  useRouter,
} from '@tanstack/react-router'
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools'
import { TanStackDevtools } from '@tanstack/react-devtools'
import { useQuery } from '@tanstack/react-query'
import { AppShell } from '@/features/shell'
import type { RouterContext } from '../main'

import '../styles.css'

async function fetchMe() {
  try {
    const res = await fetch('/api/me')
    return res.ok
      ? ((await res.json()) as {
          id: string
          email: string
          name: string
          avatarUrl: string | null
        })
      : null
  } catch {
    return null
  }
}

export const Route = createRootRouteWithContext<RouterContext>()({
  // Runs BEFORE any child route's beforeLoad — ensures the ['me'] cache is
  // always populated so child guards can rely on getQueryData(['me']).
  // Only fetches when undefined (never fetched). The login page calls
  // queryClient.removeQueries(['me']) before OAuth so this refetches on return.
  beforeLoad: async ({ context: { queryClient } }) => {
    if (queryClient.getQueryData(['me']) === undefined) {
      const user = await fetchMe()
      queryClient.setQueryData(['me'], user)
    }
  },
  errorComponent: RootError,
  component: RootComponent,
})

function RootError({ error }: { error: unknown }) {
  const message = error instanceof Error ? error.message : String(error)
  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 flex items-center justify-center p-4">
      <div className="text-center space-y-4 max-w-sm">
        <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
          Something went wrong
        </p>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 font-mono">
          {message}
        </p>
        <button
          onClick={() => window.location.replace('/login')}
          className="text-sm text-indigo-600 hover:underline"
        >
          Go to login
        </button>
      </div>
    </div>
  )
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext()
  const router = useRouter()
  const { data: user } = useQuery({
    queryKey: ['me'],
    queryFn: fetchMe,
    staleTime: Infinity,
  })

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' })
    queryClient.setQueryData(['me'], null)
    await router.navigate({ to: '/login' })
  }

  const shellUser = user
    ? { name: user.name, avatarUrl: user.avatarUrl ?? undefined }
    : undefined

  return (
    <>
      {user ? (
        <AppShell user={shellUser} onLogout={handleLogout}>
          <Outlet />
        </AppShell>
      ) : (
        <Outlet />
      )}
      <TanStackDevtools
        config={{ position: 'bottom-right' }}
        plugins={[
          { name: 'TanStack Router', render: <TanStackRouterDevtoolsPanel /> },
        ]}
      />
    </>
  )
}
