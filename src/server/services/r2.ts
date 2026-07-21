import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3'
import { Upload } from '@aws-sdk/lib-storage'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import type { Readable } from 'node:stream'
import { env } from '../config/env'

const s3 = new S3Client({
  region: 'auto',
  endpoint:
    env.R2_ENDPOINT || `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  // MinIO (and most non-R2 S3-compatible stores) need path-style addressing
  // (host/bucket/key) rather than R2's virtual-hosted-style (bucket.host/key).
  forcePathStyle: !!env.R2_ENDPOINT,
  credentials: {
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
  },
})

/** Generate a presigned PUT URL for browser-direct uploads (15 min expiry). */
export async function createUploadUrl(
  key: string,
  contentType: string,
  expiresIn = 900,
): Promise<string> {
  const command = new PutObjectCommand({
    Bucket: env.R2_BUCKET,
    Key: key,
    ContentType: contentType,
  })
  return getSignedUrl(s3, command, { expiresIn })
}

/** Check if an object exists and return its metadata. Returns null on 404. */
export async function headObject(
  key: string,
): Promise<{ contentType: string; contentLength: number } | null> {
  try {
    const command = new HeadObjectCommand({ Bucket: env.R2_BUCKET, Key: key })
    const res = await s3.send(command)
    return {
      contentType: res.ContentType ?? '',
      contentLength: res.ContentLength ?? 0,
    }
  } catch (err: unknown) {
    if (
      err instanceof Error &&
      ('$metadata' in err
        ? (err as { $metadata?: { httpStatusCode?: number } }).$metadata
            ?.httpStatusCode === 404
        : err.name === 'NoSuchKey' || err.name === 'NotFound')
    ) {
      return null
    }
    throw err
  }
}

/** Stream an object from R2 (not buffered — returns a Node.js Readable). */
export async function getObjectStream(key: string): Promise<Readable> {
  const command = new GetObjectCommand({ Bucket: env.R2_BUCKET, Key: key })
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
    Bucket: env.R2_BUCKET,
    Key: key,
    Body: body,
    ContentType: contentType,
  })
  await s3.send(command)
}

/**
 * Stream a body (Node Readable or web ReadableStream) to R2 using multipart
 * upload. Nothing is buffered in heap — data flows in ~5 MB chunks.
 */
export async function putObjectStream(
  key: string,
  body: Readable | ReadableStream,
  contentType: string,
): Promise<void> {
  const upload = new Upload({
    client: s3,
    params: {
      Bucket: env.R2_BUCKET,
      Key: key,
      Body: body as Readable,
      ContentType: contentType,
    },
  })
  await upload.done()
}

/** Delete an object from R2. */
export async function deleteObject(key: string): Promise<void> {
  const command = new DeleteObjectCommand({ Bucket: env.R2_BUCKET, Key: key })
  await s3.send(command)
}
