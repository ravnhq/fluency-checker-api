# Streaming, Buffering, and Content-Type Correctness — Shaping Notes

## Scope

Fix three correctness issues in the upload → assess pipeline:

- Audio files from R2 buffered into heap memory (up to 200 MB) instead of written to disk like video
- `file.type` is browser-provided and can be empty string — no client-side fallback to extension-based resolution
- XHR upload errors show only HTTP status, not the R2/S3 XML error body that explains why

## Decisions

- **Uniform disk path**: both audio and video in `extractAudioFromR2` stream to a temp file first — audio then reads it back directly, video goes through ffmpeg. Same cleanup pattern, no special-casing.
- **`resolveContentType` extracted to a standalone util**: `src/frontend/lib/resolve-content-type.ts` — testable without the React hook, reusable by other upload surfaces.
- **Client-side gate before API call**: if contentType resolves to empty string, throw a user-friendly error immediately rather than letting the server reject it.
- **XHR responseText capped at 300 chars**: R2/S3 error XML can be verbose; truncating keeps errors readable.

## Context

- **Visuals:** None
- **References:** `src/server/services/audio.ts`, `src/frontend/features/assessments/hooks/useAssessments.ts`
- **Product alignment:** N/A
