import { Storage } from '@google-cloud/storage'
import type { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { getGcsConfig } from '../config/external-env'

const config = getGcsConfig()

const storage = new Storage({
  projectId: config.projectId,
  ...(config.emulatorHost ? { apiEndpoint: config.emulatorHost } : {}),
  ...(config.clientEmail && config.privateKey
    ? {
        credentials: {
          client_email: config.clientEmail,
          // Env vars can't carry real newlines — \n is escaped on the way in.
          private_key: config.privateKey.replace(/\\n/g, '\n'),
        },
      }
    : {}),
})

function bucket() {
  return storage.bucket(config.bucket)
}

/**
 * fake-gcs-server generates signed URLs at `/{bucket}/{object}` (correct for
 * real GCS's XML API) but its own emulator doesn't route that path — it only
 * implements the JSON API's media-upload endpoint. This is a known,
 * documented emulator limitation (github.com/fsouza/fake-gcs-server#1318),
 * not something real GCS needs — only rewrite when pointed at the emulator.
 *
 * Second, separate emulator quirk: fake-gcs-server's media-upload endpoint
 * only accepts POST, while a real GCS "write" signed URL is specifically for
 * PUT (baked into the V4 signature itself). Real GCS clients must still PUT
 * this URL — that's correct and unaffected. Anything testing locally against
 * fake-gcs-server directly (e.g. a manual curl) needs to use POST instead,
 * purely because of this emulator's own limitation.
 */
function rewriteForEmulator(url: string): string {
  const parsed = new URL(url)
  const [, bucketName, ...objectParts] = parsed.pathname.split('/')
  const objectKey = objectParts.join('/')
  parsed.pathname = `/upload/storage/v1/b/${bucketName}/o`
  parsed.searchParams.set('uploadType', 'media')
  parsed.searchParams.set('name', objectKey)
  return parsed.toString()
}

/** Generate a presigned PUT URL for browser-direct uploads (15 min expiry). */
export async function createUploadUrl(
  key: string,
  contentType: string,
  expiresIn = 900,
): Promise<string> {
  const [url] = await bucket()
    .file(key)
    .getSignedUrl({
      version: 'v4',
      action: 'write',
      expires: Date.now() + expiresIn * 1000,
      contentType,
    })
  return config.emulatorHost ? rewriteForEmulator(url) : url
}

/** Check if an object exists and return its metadata. Returns null on 404. */
export async function headObject(
  key: string,
): Promise<{ contentType: string; contentLength: number } | null> {
  try {
    const [metadata] = await bucket().file(key).getMetadata()
    return {
      contentType: metadata.contentType ?? '',
      contentLength: Number(metadata.size ?? 0),
    }
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 404) {
      return null
    }
    throw err
  }
}

/** Stream an object from GCS (not buffered — returns a Node.js Readable). */
export async function getObjectStream(key: string): Promise<Readable> {
  return bucket().file(key).createReadStream()
}

/** Server-side upload — mirrors r2.ts's putObject for parity between the two clients. */
export async function putObject(
  key: string,
  body: Buffer | Uint8Array,
  contentType: string,
): Promise<void> {
  await bucket().file(key).save(Buffer.from(body), { contentType })
}

/**
 * Stream a body (Node Readable) to GCS. Nothing is buffered in heap — GCS's
 * write stream handles chunking internally, same intent as r2.ts's
 * multipart-based putObjectStream.
 */
export async function putObjectStream(
  key: string,
  body: Readable,
  contentType: string,
): Promise<void> {
  const writeStream = bucket().file(key).createWriteStream({
    contentType,
    resumable: false,
  })
  await pipeline(body, writeStream)
}

/** Delete an object from GCS. */
export async function deleteObject(key: string): Promise<void> {
  await bucket().file(key).delete({ ignoreNotFound: true })
}
