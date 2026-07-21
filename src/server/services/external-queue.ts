import { CloudTasksClient } from '@google-cloud/tasks'
import { runExternalAssessment } from './external-assessment'
import type { RunExternalAssessmentOpts } from './external-assessment'
import { failExternalAssessment } from '../db/external-repository'
import { getCloudTasksConfig } from '../config/external-env'
import type { CloudTasksConfig } from '../config/external-env'

let cloudTasksClient: CloudTasksClient | null = null
function getClient(): CloudTasksClient {
  cloudTasksClient ??= new CloudTasksClient()
  return cloudTasksClient
}

async function enqueueViaCloudTasks(
  payload: RunExternalAssessmentOpts,
  config: CloudTasksConfig,
): Promise<void> {
  const client = getClient()
  const parent = client.queuePath(
    config.projectId,
    config.location,
    config.queue,
  )
  const url = `${config.internalBaseUrl}/internal/process/${payload.jobId}`

  await client.createTask({
    parent,
    task: {
      httpRequest: {
        httpMethod: 'POST',
        url,
        headers: { 'Content-Type': 'application/json' },
        body: Buffer.from(JSON.stringify(payload)).toString('base64'),
        oidcToken: {
          serviceAccountEmail: config.serviceAccountEmail,
          audience: config.internalBaseUrl,
        },
      },
    },
  })
}

/**
 * Enqueues the actual ffmpeg+LLM work for one external job.
 *
 * "Direct" mode (default — no CLOUD_TASKS_QUEUE configured, since no GCP
 * project/queue exists yet): fires the work in-process, same as before.
 * Fine locally; unsafe on Cloud Run, since its default CPU allocation only
 * guarantees CPU during active request processing — background work
 * started inside a request handler can get throttled once the response
 * has been sent.
 *
 * "Cloud Tasks" mode (CLOUD_TASKS_QUEUE set): enqueues a task pointing at
 * POST /internal/process/:id instead, so the work runs in its own
 * guaranteed-CPU request lifecycle (the task delivery is itself a normal
 * incoming request). Can't be meaningfully tested without a real queue —
 * see the GCP deployment plan.
 */
export function enqueueExternalProcessing(
  payload: RunExternalAssessmentOpts,
): void {
  const cloudTasksConfig = getCloudTasksConfig()

  if (cloudTasksConfig) {
    void enqueueViaCloudTasks(payload, cloudTasksConfig).catch(async (err) => {
      console.error(
        `[external:${payload.jobId}] failed to enqueue Cloud Task`,
        err,
      )
      await failExternalAssessment(
        payload.jobId,
        'Assessment failed — please try again or contact support.',
      ).catch((e: Error) =>
        console.error(
          `[external:${payload.jobId}] also failed to mark job as failed`,
          e,
        ),
      )
    })
    return
  }

  void runExternalAssessment(payload).catch((err) => {
    console.error(`[external:${payload.jobId}] processing failed to start`, err)
  })
}
