import { createFileRoute } from '@tanstack/react-router'
import { AssessmentsDashboard, useAssessments } from '@/features/assessments'

export const Route = createFileRoute('/assessments')({
  component: AssessmentsPage,
})

function AssessmentsPage() {
  const { assessments, createAssessment, deleteAssessment } = useAssessments()

  return (
    <AssessmentsDashboard
      assessments={assessments}
      onCreateAssessment={createAssessment}
      onDeleteAssessment={deleteAssessment}
    />
  )
}
