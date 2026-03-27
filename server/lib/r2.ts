import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import type { Readable } from 'node:stream'

const R2_ACCOUNT_ID = process.env.R2_ACCOUNT_ID ?? ''
const R2_BUCKET = process.env.R2_BUCKET ?? ''

const s3 = new S3Client({
  region: 'auto',
  endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID ?? '',
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY ?? '',
  },
})

/** Generate a presigned PUT URL for browser-direct uploads (1 hour expiry). */
export async function createUploadUrl(
  key: string,
  contentType: string,
): Promise<string> {
  const command = new PutObjectCommand({
    Bucket: R2_BUCKET,
    Key: key,
    ContentType: contentType,
  })
  return getSignedUrl(s3, command, { expiresIn: 3600 })
}

/** Stream an object from R2 (not buffered — returns a Node.js Readable). */
export async function getObjectStream(key: string): Promise<Readable> {
  const command = new GetObjectCommand({ Bucket: R2_BUCKET, Key: key })
  const response = await s3.send(command)
  return response.Body as Readable
}

/** Server-side upload (e.g. Grain flow — upload downloaded recording to R2). */
export async function putObject(
  key: string,
  body: Buffer | Uint8Array,
  contentType: string,
): Promise<void> {
  const command = new PutObjectCommand({
    Bucket: R2_BUCKET,
    Key: key,
    Body: body,
    ContentType: contentType,
  })
  await s3.send(command)
}
