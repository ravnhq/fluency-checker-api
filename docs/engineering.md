# Engineering Decisions

> A narrative account of how the assessment pipeline was designed and why. Every major choice traces back to a specific constraint, a research finding, or a failure mode we encountered.

---

## What the system does

English Coordinator's assessment pipeline takes a recording of an English conversation and produces a CEFR-aligned fluency report. The user uploads a file (or selects a Grain recording), picks a candidate name and model, and within 30–90 seconds receives scores across 9 linguistic dimensions with a confidence flag and evidence-backed summaries.

The hard part is not the UI or the database. The hard part is getting the LLM to **listen to the audio** instead of reading the transcript.

---

## The pipeline as it stands today

```mermaid
flowchart TD
    A[Recording\n.mp4 / .mp3 / .webm] --> B[ffmpeg\nmono 16 kHz MP3]
    B --> C{pipeline}

    C -->|dual — default| D1["Call 1: Delivery\naudio only → no transcript\npronunciation · fluency\naccent · interaction"]
    C -->|dual — default| D2["Call 2: Content\ntranscript only → no audio\nvocabulary · grammar\ncoherence · pragmatics\ntaskAchievement"]
    C -->|single — legacy| E["One call\naudio + framed transcript\nall 9 dimensions"]

    D1 --> F[merge scores]
    D2 --> F
    E --> F

    F --> G[computeOverallLevel\nconservative median]
    G --> H[computeConfidence\ndimension spread + B1/B2 flag]
    H --> I[store resultJson\nin PostgreSQL]
    I --> J[SSE → browser]
```

Each box represents a deliberate decision. The sections below explain them.

---

## Why ffmpeg — and why 16 kHz mono MP3

Every supported model (Gemini 2.x/3.x, GPT-4o Audio) accepts audio in the same format: a reasonably compressed mono signal in the 8–16 kHz range. The raw recording from Grain or a browser upload is typically a multi-channel video or high-bitrate audio file that is 10–100× larger than necessary.

**16 kHz** is the standard sample rate for speech processing. Human voice occupies 0–8 kHz; Nyquist tells us 16 kHz capture rate captures all of it. Going higher wastes bandwidth and tokens with no accuracy gain. Going lower (8 kHz telephony) loses the 4–8 kHz range where sibilants live — which matters for pronunciation scoring.

**Mono** is chosen because we are scoring one speaker. Stereo doubles the data size and adds a channel the model cannot usefully distinguish in a job interview recording.

**MP3** rather than WAV or FLAC: all target models accept MP3; it compresses speech well; and `libmp3lame` is bundled in `ffmpeg-static` so there is no external dependency to manage.

**Why ffmpeg-static specifically:** it ships a statically-linked binary as an npm package, so the server has a guaranteed ffmpeg version without requiring it to be installed on the host. This is critical for deployment reproducibility — the same binary runs in development and production.

The conversion command:
```
ffmpeg -i <input> -vn -acodec libmp3lame -ar 16000 -ac 1 -y <output.mp3>
```

`-vn` strips video tracks. `-ar 16000` resamples to 16 kHz. `-ac 1` forces mono. The output is written to a temp file, not buffered in memory, because recordings can be up to 200 MB and Node.js heap is not the right place for that.

---

## Why streaming upload (presigned R2 URL)

The body limit on the Hono server is deliberately set to 5 MB. This is not arbitrary — it prevents memory exhaustion when many assessments run concurrently.

Sending a 150 MB interview recording through the server would require:
1. The browser to POST the file to the server (slow, one HTTP connection held open)
2. The server to buffer the full file in memory or stream to disk before forwarding
3. The server to then forward it to R2

Instead, the browser gets a presigned PUT URL directly for R2 and uploads there. The server is never involved in the file transfer. It only coordinates: issuing the URL, validating the intent on use, and streaming the file from R2 to disk for ffmpeg.

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Hono server
    participant R2 as Cloudflare R2

    B->>S: GET /api/upload-url (tiny request)
    S->>R2: generate presigned PUT
    S->>DB: insert upload_intent
    S-->>B: { uploadUrl, objectKey }
    B->>R2: PUT file (bypasses server entirely)
    B->>S: POST /api/assess/r2 { objectKey }
    S->>R2: GetObject stream → temp file → ffmpeg
    S->>R2: DeleteObject (finally block)
```

The `upload_intent` table prevents replay attacks: each `objectKey` can be consumed exactly once. The presigned URL and the intent both expire after 15 minutes.

**Why R2 instead of S3:** R2 has no egress fees — the server downloads the file from R2 to run ffmpeg at zero data cost. S3 charges per GB out. For a product where every assessment downloads a 50–200 MB file, this is a meaningful operational difference.

---

## Why Node streams instead of loading files into memory

Once the server needs the file (for ffmpeg), it has two options: read the whole thing into a `Buffer` first, or stream it directly to disk. We always choose streams.

A 150 MB recording loaded into a `Buffer` occupies 150 MB of Node.js heap for the entire duration of the ffmpeg conversion — which can take 10–30 s. With multiple concurrent assessments running, this stacks:

```
3 concurrent assessments × 150 MB = 450 MB heap pressure
```

Node.js runs a single-threaded event loop. The garbage collector pauses the loop to reclaim memory. Large buffers cause longer, more frequent GC pauses, which delays SSE writes to other clients and makes the server feel slow under load.

The streaming alternative keeps the heap flat:

```mermaid
flowchart LR
    R2[R2 GetObject\nReadable stream] -->|pipeline| DISK[temp file on disk]
    DISK --> FFMPEG[ffmpeg child process\nreads from disk]
    FFMPEG --> MP3[output MP3\ntemp file]
    MP3 -->|readFile| LLM[LLM API call\nUint8Array]
    MP3 -->|unlink| CLEAN[cleanup]
```

`pipeline(r2Stream, createWriteStream(inputPath))` from `node:stream/promises` drains the R2 response body chunk-by-chunk directly to disk without ever holding more than a single chunk in memory. Node.js's backpressure mechanism automatically pauses the R2 source if the disk write falls behind, preventing unbounded buffering.

The final step — reading the MP3 into a `Uint8Array` to send to the LLM — does load the compressed audio into memory, but by then ffmpeg has already reduced the file to a fraction of its original size (a 150 MB video becomes roughly 3–8 MB of mono 16 kHz MP3). That size is acceptable to buffer for the API call.

The same principle applies to the Grain download path: `putObjectStream` uses the AWS SDK's `Upload` class which chunks the Grain response body in 5 MB parts and uploads them to R2 without buffering the full recording in heap.

---

## Why SSE instead of polling

The assessment takes 20–90 seconds. The two realistic choices are polling (`GET /api/assessments/:id` every N seconds) and a persistent connection.

SSE was chosen over polling because:
- The browser can update the UI the instant each stage completes (`extracting_audio`, `assessing`, `done`) rather than on the next poll interval
- No wasted requests — polling at 3 s would fire 20–30 requests per assessment even when nothing changed
- SSE is a single standard HTTP response; no WebSocket upgrade needed

SSE was chosen over WebSockets because:
- The communication is unidirectional (server → browser only)
- Hono has first-class `streamSSE` support
- No connection management overhead

The browser uses `fetch` with a streaming reader. On `created` and `done` events it invalidates the React Query `['assessments']` key, which triggers a background refetch and updates the card.

---

## The audio-transcript problem — the most important architectural decision

The research behind `docs/llm-configuration.md` (Gadhia et al., arXiv 2602.11488) measured how often Gemini ignores audio in favour of the transcript. The result was alarming:

| Condition | Transcript wins |
|-----------|----------------|
| Text vs text | 1.6% |
| Audio vs transcript | **16.6%** |
| "Transcribe first" instruction | **33.0%** |

This is not a prompt wording issue. It is a fundamental property of how these models process multimodal input: the text modality dominates. A candidate who says "responsable" for "responsible" will have the ASR transcript say "responsible" — and if the model anchors on the transcript, the mispronunciation is invisible to the scorer.

**Why this matters specifically for CEFR:** the dimensions that most differentiate adjacent levels (B1 vs B2) are pronunciation, fluency, and accent — the dimensions that live entirely in the audio. If the model reads the transcript instead of listening to the recording for these dimensions, the scores are measuring the ASR quality, not the candidate's English.

We addressed this in two stages:

### Stage 1 — Transcript framing (Fix #1)

The simplest mitigation is to change how the transcript is introduced. Instead of presenting it as authoritative:

```
Transcript:
<text>
```

We frame it as fallback context:

```
Auto-generated transcript (ASR output — may contain errors.
For pronunciation, fluency, and accent dimensions: trust the audio
recording, not this text):
<text>
```

This reduced text dominance from ~16% to ~3–5% in the study. One line of code.

### Stage 2 — Dual-call pipeline (Fix #3)

The framing fix helps but does not eliminate the problem. The architectural fix is to separate the evidence sources completely: the delivery call receives **no transcript at all**.

```mermaid
flowchart LR
    subgraph "Delivery call"
        A1[Audio bytes only] --> M1[system-prompt-delivery.txt\nNo transcript in user message]
        M1 --> R1[pronunciation\nfluency\naccent\ninteraction]
    end

    subgraph "Content call"
        A2[Transcript only] --> M2[system-prompt-content.txt\nNo audio in user message]
        M2 --> R2[vocabulary\ngrammar\ncoherence\npragmatics\ntaskAchievement]
    end

    R1 & R2 --> MERGE[merge → 9 dimensions\ncomputeOverallLevel\ncomputeConfidence]
```

The model cannot anchor on a transcript that does not exist. The research basis for this split is Kucia et al. (2025, arXiv 2604.00259) on Multi-Trait Specialization (MTS): scoring dimensions separately improved QWK by +0.437 on TOEFL11 vs holistic scoring. The additional benefit here is the clean evidence-source separation.

**The two calls run in parallel** (`Promise.all`) so latency is the max of the two, not the sum. Typical wall-clock time with Gemini 2.5 Flash: 30–50 s per call, ~50 s total.

**Cost:** ~2× API tokens vs single-call. This is the explicit tradeoff surfaced in the UI's pipeline selector.

---

## Why generateObject with Zod schemas

The original implementation used `generateText` followed by manual JSON parsing:

```typescript
const text = await generateText(...)
const json = extractJSON(text)       // strip fences, try parse, try jsonrepair
const result = json as AssessmentResult  // cast, hope for the best
```

This failed in several ways:
- The model occasionally returned an empty string (safety filter, timeout, or context overflow), causing `JSON.parse("")` to throw `Unexpected end of JSON input`
- Some models wrapped the response in markdown fences; others used `<assessment>` tags; others returned plain JSON — the extraction logic had to handle all variants
- Parse failures were silent until they crashed the SSE stream mid-assessment

`generateObject` (AI SDK v6) with Zod schemas moves the reliability guarantee into the SDK. The model is put into JSON mode — for Gemini this is the native structured output API; for others it injects schema instructions — and the output is validated before it reaches application code. If validation fails the SDK throws a typed, diagnosable error.

```typescript
const { object } = await generateObject({
  model: openrouter(model),
  schema: singleAssessmentSchema,   // z.object({ overallLevel, scores: {...}, summary })
  messages: [...]
})
// object is typed as SingleAssessment — no casting, no parse, no repair
```

Three schemas exist:
- `singleAssessmentSchema` — all 9 dimensions, for single-call pipeline
- `deliverySchema` — 4 audio dimensions + `deliverySummary`, for dual-call call 1
- `contentSchema` — 5 text dimensions + `contentSummary`, for dual-call call 2

---

## Why the conservative median for overallLevel

The model returns its own `overallLevel` estimate but the server **always recomputes it** from the 9 dimension scores. The algorithm is the conservative median: with 9 values sorted ascending, the 5th is the median. For even counts, the lower middle value is taken.

This design is intentional:
1. The model's own `overallLevel` is sometimes inconsistent with its dimension scores (it may say B2 while scoring vocabulary B1, grammar B1, etc.). Server-side recomputation enforces consistency.
2. The conservative tie-breaking rule slightly reduces inflation at the B1/B2 boundary — the most commercially sensitive boundary and the hardest for the model to classify correctly (published F1 = 0.68).

---

## Why confidence flagging — and why B1/B2 is always low confidence

After `computeOverallLevel`, we compute a `confidence` value based on how much the 9 dimension scores disagree:

```
spread = max_dimension_index − min_dimension_index
high:   spread ≤ 1  (all dimensions within 1 CEFR level)
medium: spread = 2
low:    spread ≥ 3
```

Additionally, **any B1 or B2 overall level is always flagged as low confidence**, regardless of spread. This is not a heuristic — it is grounded in published accuracy data:

> B2 F1 = 0.681 in German CEFR classification (arXiv 2512.06483).
> The model is wrong ~32% of the time at the B1/B2 boundary.

B1/B2 is also the most commercially important boundary — it is where most hiring decisions are made. Presenting a B2 result with the same visual confidence as a C1 result hides meaningful uncertainty from the recruiter.

The `confidence` value is stored in `resultJson` alongside the scores and surfaced in two places in the UI:
- A small badge on the assessment card (`⚠ Review` or `⚠ Mixed`)
- A contextual banner in the detail view explaining the specific reason (B1/B2 boundary or wide dimension spread)

---

## Why error messages are sanitised before reaching the UI

AWS SDK errors contain phrases like "The request signature we calculated does not match the signature you provided. Check your secret access key and signing method." OpenRouter authentication errors say "User not found." These messages are accurate for engineers but useless and confusing for recruiters.

The `toUserError` function in `assessment.ts` maps every known infrastructure error pattern to a short, actionable message. The full error (message + stack trace + API response body) is always logged to `console.error` with the assessment ID prefix so engineers can diagnose it. The recruiter sees:

> Storage credentials are invalid — please contact support.

The patterns are checked in specificity order: OpenRouter-specific `user not found` is checked before the generic `not found` R2 pattern, which was a real bug caught by the test suite.

---

## Why R2 files are deleted in finally blocks

The original code deleted the R2 object in the success path only:

```typescript
try {
  // ... assess ...
  await deleteObject(objectKey)   // only runs on success
  await completeAssessment(...)
} catch (err) {
  await failAssessment(...)       // object stays in R2 forever
}
```

If the LLM call fails, the recording would remain in R2 indefinitely. At 50–200 MB per recording and variable failure rates, this accumulates significant storage cost.

The fix is `try/finally`:

```typescript
try {
  // ... assess ...
} catch (err) {
  // ... fail ...
} finally {
  await deleteObject(objectKey).catch(...)   // always runs
}
```

For the Grain path, the `r2Key` is `null` before the try block and assigned only after `putObjectStream` succeeds, so the finally block only attempts deletion when a file actually exists.

---

## What comes next

The three improvements above (transcript framing, dual-call pipeline, confidence flagging) address the most impactful problems that can be fixed in code. The next two improvements require either external input or more engineering:

**Calibration examples (Fix #2):** Adding one labeled speech excerpt per CEFR level to the system prompts. This is the single largest accuracy lever in the literature — Yancey et al. (2023) showed it moves QWK from ~0.50 to 0.81. Blocked on a session with a certified English teacher to label real excerpts from existing interviews.

**Acoustic feature injection (Fix #5):** Computing speech rate, pause ratio, and filler word rate from the audio using ffmpeg `silencedetect` + `astats` filters, then injecting them as structured numbers into the prompt before the LLM call. This makes the most predictive features (speech rate r=0.89, silence ratio r=−0.36) explicit and hard for the model to ignore even when it is tempted to anchor on text. Full implementation plan and code in `docs/llm-configuration.md` Section 5.

See `docs/llm-configuration.md` for the full research basis and implementation details for both.
