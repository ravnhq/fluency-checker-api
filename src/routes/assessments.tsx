import { createFileRoute, redirect } from '@tanstack/react-router'
import { AssessmentsDashboard, useAssessments } from '@/features/assessments'

export const Route = createFileRoute('/assessments')({
  beforeLoad: ({ context: { queryClient } }) => {
    if (!queryClient.getQueryData(['me'])) throw redirect({ to: '/login' })
  },
  component: AssessmentsPage,
})

function AssessmentsPage() {
  const {
    assessments,
    isLoading,
    error,
    createAssessment,
    deleteAssessment,
    isCreating,
    uploadProgress,
  } = useAssessments()

  return (
    <AssessmentsDashboard
      assessments={assessments}
      isLoading={isLoading}
      error={error as Error | null}
      isCreating={isCreating}
      uploadProgress={uploadProgress}
      onCreateAssessment={createAssessment}
      onDeleteAssessment={deleteAssessment}
    />
  )
}
