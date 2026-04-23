/**
 * Smoke-test for Cloudflare R2 connectivity.
 * Reads credentials from the environment (use --env-file=.env with tsx).
 *
 * Usage:
 *   tsx --env-file=.env scripts/test-r2.ts
 *
 * Tests in order:
 *   1. PUT  — upload a small test object
 *   2. HEAD — verify the object exists and check metadata
 *   3. GET  — download and confirm the content matches
 *   4. DELETE — clean up the test object
 */
import {
  S3Client,
  PutObjectCommand,
  HeadObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3'
import { env } from '../src/server/config/env.js'

const TEST_KEY = `_smoke-test/${Date.now()}.txt`
const TEST_BODY = 'fluency-checker r2 smoke test'

const s3 = new S3Client({
  region: 'auto',
  endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
  },
})

console.log(`\nR2 smoke test`)
console.log(`  account : ${env.R2_ACCOUNT_ID}`)
console.log(`  bucket  : ${env.R2_BUCKET}`)
console.log(`  key id  : ${env.R2_ACCESS_KEY_ID.slice(0, 8)}…`)
console.log(`  test key: ${TEST_KEY}\n`)

async function run() {
  // 1. PUT
  process.stdout.write('PUT  … ')
  await s3.send(new PutObjectCommand({
    Bucket: env.R2_BUCKET,
    Key: TEST_KEY,
    Body: TEST_BODY,
    ContentType: 'text/plain',
  }))
  console.log('✓')

  // 2. HEAD
  process.stdout.write('HEAD … ')
  const head = await s3.send(new HeadObjectCommand({
    Bucket: env.R2_BUCKET,
    Key: TEST_KEY,
  }))
  console.log(`✓  (${head.ContentLength} bytes, ${head.ContentType})`)

  // 3. GET
  process.stdout.write('GET  … ')
  const get = await s3.send(new GetObjectCommand({
    Bucket: env.R2_BUCKET,
    Key: TEST_KEY,
  }))
  const body = await get.Body!.transformToString()
  if (body !== TEST_BODY) throw new Error(`content mismatch: got "${body}"`)
  console.log('✓')

  // 4. DELETE
  process.stdout.write('DEL  … ')
  await s3.send(new DeleteObjectCommand({
    Bucket: env.R2_BUCKET,
    Key: TEST_KEY,
  }))
  console.log('✓')

  console.log('\n✓ All R2 operations succeeded.\n')
}

run().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err)
  console.error(`\n✗ Failed: ${msg}\n`)
  process.exit(1)
})
