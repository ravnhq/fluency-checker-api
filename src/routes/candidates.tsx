import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/candidates')({
  beforeLoad: ({ context: { queryClient } }) => {
    if (!queryClient.getQueryData(['me'])) throw redirect({ to: '/login' })
  },
  component: CandidatesPage,
})

function CandidatesPage() {
  return (
    <div className="flex flex-col items-center justify-center py-20 px-4">
      <div className="w-14 h-14 rounded-2xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center mb-4">
        <span className="text-2xl">👤</span>
      </div>
      <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-100 mb-2">
        Candidate Profiles
      </h1>
      <p className="text-sm text-zinc-500 dark:text-zinc-400 text-center max-w-xs">
        Coming soon — manage candidates, view assessment history, and track
        progress.
      </p>
    </div>
  )
}
