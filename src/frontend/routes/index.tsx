import { createFileRoute, Navigate, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/')({
  beforeLoad: ({ context: { queryClient } }) => {
    if (!queryClient.getQueryData(['me'])) throw redirect({ to: '/login' })
  },
  component: IndexRedirect,
})

function IndexRedirect() {
  return <Navigate to="/assessments" />
}
