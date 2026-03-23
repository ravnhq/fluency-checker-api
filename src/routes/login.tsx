import { createFileRoute, redirect } from '@tanstack/react-router'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'

export const Route = createFileRoute('/login')({
  beforeLoad: ({ context: { queryClient } }) => {
    const user = queryClient.getQueryData(['me'])
    if (user) throw redirect({ to: '/' })
  },
  component: LoginPage,
})

function LoginPage() {
  const { queryClient } = Route.useRouteContext()

  function handleGoogleLogin() {
    // Clear the cache so root beforeLoad re-fetches /api/me after OAuth completes.
    // Without this, the null cached from the initial unauthenticated visit would
    // prevent the refetch and the user would be stuck on the login page.
    queryClient.removeQueries({ queryKey: ['me'] })
    window.location.href = '/api/auth/google'
  }

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 flex items-center justify-center">
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center">
          <CardTitle className="text-2xl">Fluency Checker</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="text-sm text-zinc-500 dark:text-zinc-400 text-center">
            Sign in to assess candidates
          </p>
          <Button onClick={handleGoogleLogin} className="w-full">
            Sign in with Google
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
