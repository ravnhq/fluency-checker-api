import { runExternalAssessment } from './external-assessment'
import type { RunExternalAssessmentOpts } from './external-assessment'

/**
 * PLACEHOLDER — this is the seam where the planned GCP deployment enqueues a
 * Cloud Task pointing at an internal, Cloud-Tasks-OIDC-guarded processing
 * endpoint, so the actual audio/LLM work gets its own guaranteed-CPU request
 * lifecycle instead of running after this handler's response has been sent
 * (see the external route/schema scoping notes for why that matters on
 * Cloud Run's default CPU allocation model).
 *
 * No GCP project/queue exists yet to build or test that against, so for now
 * this just kicks the same work off directly, without blocking the caller.
 * Swapping in a real Cloud Tasks client call is intentionally isolated to
 * this one function.
 */
export function enqueueExternalProcessing(
  payload: RunExternalAssessmentOpts,
): void {
  void runExternalAssessment(payload).catch((err) => {
    console.error(`[external:${payload.jobId}] processing failed to start`, err)
  })
}
