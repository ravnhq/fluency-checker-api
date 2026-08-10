# Assessment Pipeline

## Overview

An assessment takes a recording (audio or video) plus an optional transcript and produces a structured CEFR evaluation. The dual pipeline (default) scores 11 dimensions; the legacy single-call pipeline scores the original 9. The pipeline has three entry points and two LLM modes.

## Entry points

| Source | Handler | When to use |
|--------|---------|-------------|
| R2 upload | `POST /api/assess/r2` | Browser-uploaded file (main path) |
| Multipart | `POST /api/assess/multipart` | Direct file post (legacy / testing) |
| Grain | `POST /api/assess/grain` | Grain.ai meeting recording |

All three converge on the same core: ffmpeg audio extraction → LLM call → store result.

## R2 upload path (main)

```mermaid
flowchart TD
    A[Browser selects file] --> B[GET /api/upload-url]
    B --> C[consumeUploadIntent — marks objectKey as in-flight]
    C --> D[Browser PUT to R2 presigned URL]
    D --> E[POST /api/assess/r2]
    E --> F{pipeline?}
    F -->|single| G[callLLM\naudio + transcript → 9 dims]
    F -->|dual| H[callLLMDual\n2 parallel calls]
    H --> H1[Delivery call\naudio only → 4 dims]
    H --> H2[Content call\ntranscript only → 5 dims]
    H1 & H2 --> I[merge + computeOverallLevel]
    G --> I
    I --> J[computeConfidence]
    J --> K[completeAssessment — store resultJson]
    K --> L[SSE: stage=done]
    E --> M[finally: deleteObject from R2]
```

## Grain path

```mermaid
flowchart TD
    A[Recruiter picks Grain recording] --> B[POST /api/assess/grain]
    B --> C[fetch transcript.txt from Grain API]
    C --> D[INSERT assessment status=processing]
    D --> E[fetch recording binary from Grain]
    E --> F[stream to R2 — r2Key set here]
    F --> G[extractAudioFromR2\nffmpeg to mono 16kHz MP3]
    G --> H{pipeline?}
    H -->|dual| I[2 parallel generateObject calls]
    H -->|single| J[1 generateObject call]
    I & J --> K[merge + confidence]
    K --> L[completeAssessment]
    L --> M[SSE: stage=done]
    B --> N[finally: deleteObject r2Key if set]
```

The `r2Key` variable is declared as `null` before the try block and assigned only after `putObjectStream` succeeds. The `finally` block deletes it only when non-null, so a failure before the upload never tries to delete a non-existent object.

## Audio extraction

ffmpeg is bundled via `ffmpeg-static` and runs in-process as a child process. The conversion always produces mono 16 kHz MP3 — the format all supported LLMs accept.

```mermaid
flowchart LR
    subgraph Input
        A[audio/mp3\naudio/wav\naudio/ogg] --> SKIP[read directly]
        B[video/mp4\nvideo/quicktime\nvideo/webm\n…] --> FFMPEG
    end
    FFMPEG[ffmpeg\n-vn -acodec libmp3lame\n-ar 16000 -ac 1] --> OUT[Uint8Array\nmono 16kHz MP3]
    SKIP --> OUT
```

Video is written to a temp file first, converted, then the MP3 is read back. Both temp files are deleted in a `finally` block.

## LLM pipelines

### Single-call (baseline)

One `generateObject` call with the original 9 dimensions. Audio and transcript are sent together. The model scores all dimensions in one response.

This pipeline was deliberately **not** extended with the two newer dimensions (`professionalCommunication`, `discourseManagement`, or per-dimension `nextLevelGuidance`) — production always uses `pipeline: 'dual'`, so this stays a stable 9-dimension baseline for eval comparison rather than picking up ongoing changes.

**Risk:** The model may anchor on the transcript for delivery dimensions (pronunciation, fluency, accent) even though the audio is present. Published research (Gadhia et al., arXiv 2602.11488) shows Gemini ignores the audio ~16% of the time when a transcript is present.

### Dual-call (recommended, default)

Two parallel `generateObject` calls targeting separate prompt files and Zod schemas.

```mermaid
flowchart TD
    subgraph "Promise.all"
        D["Delivery call\nsystem-prompt-delivery.txt\ndeliverySchema\n\nInput: audio only — NO transcript\nOutputs: pronunciation, fluency,\nacent, interaction + deliverySummary"]
        C["Content call\nsystem-prompt-content.txt\ncontentSchema\n\nInput: transcript only — NO audio\nOutputs: vocabulary, grammar,\ncoherence, pragmatics, taskAchievement,\nprofessionalCommunication,\ndiscourseManagement + contentSummary"]
    end
    D --> M[merge scores]
    C --> M
    M --> OL[computeOverallLevel\nmedian of 11 dimensions]
    OL --> CF[computeConfidence\ndimension spread + B1/B2 flag]
    OL --> NL[computeNextLevelGuidance\nlowest-scoring dimensions, joined]
```

**Why this works:** The delivery call receives no transcript at all, so the model is forced to listen to the audio. The content call receives no audio, so it focuses entirely on the language patterns in the transcript. Transcript dominance is eliminated at the architecture level, not just through prompt instructions.

**Cost:** ~2× API tokens vs single-call. The calls run in parallel so latency is not doubled.

## Prompt files

| File | Pipeline | Dimensions |
|------|----------|-----------|
| `system-prompt.txt` | single | all 9 (legacy baseline — never gains the two dual-only dimensions below) |
| `system-prompt-delivery.txt` | dual — call 1 | pronunciation, fluency, accent, interaction |
| `system-prompt-content.txt` | dual — call 2 | vocabulary, grammar, coherence, pragmatics, taskAchievement, professionalCommunication, discourseManagement |

`professionalCommunication` and `discourseManagement` were added from the English team's own manual grading rubric (see `docs/llm-configuration.md`'s Recommendations section) — judged from what's said, not acoustics, so they live in the content call only.

The `{{nameClause}}` placeholder in each file is replaced at runtime with `The candidate's name is "…". ` by `buildSystemPrompt` / `buildDeliveryPrompt` / `buildContentPrompt` in `src/server/services/prompt.ts`.

## Zod schemas

`generateObject` enforces the schema via the model's JSON mode. The schema is defined in `src/server/services/assessment-schema.ts`:

```
singleAssessmentSchema  ──── overallLevel + 9 dimensionScores + summary
deliverySchema          ──── 4 dimensionScores + deliverySummary
contentSchema           ──── 7 dimensionScores + contentSummary
```

Each `dimensionScore` requires `level: CefrLevel`, `score: int 0–100`, and `summary: string min(10)`, plus an *optional* `nextLevelGuidance: string min(10)` — one sentence on what's needed for the next level on that dimension specifically, kept separate from `summary`'s prose so it can be aggregated deterministically (see `computeNextLevelGuidance` below). It's optional at the schema level so the legacy single-call prompt doesn't need to populate it, but both `system-prompt-delivery.txt` and `system-prompt-content.txt` are instructed to always include it. If the model returns a score outside the valid range or an invalid CEFR code the SDK throws before the response reaches our code.

## Overall level computation

The server always **recomputes** `overallLevel` from the dimension scores rather than trusting the model's own estimate. The algorithm is the conservative median — with 11 dimensions (dual pipeline) that's the 6th value when sorted ascending; with 9 (single-call), the 5th. For even counts, the lower of the two middle values is used.

```
sorted levels: A2 B1 B1 B1 B2 B2 C1 C1 C1
                            ↑ median = B1 (index 4 of 9)
```

This is intentionally conservative — it reduces inflation risk at the B1/B2 boundary.

## Confidence flagging

After `computeOverallLevel`, `computeConfidence` inspects the spread of dimension indices:

```mermaid
flowchart TD
    S[spread = max_index − min_index]
    OL{overallLevel\n= B1 or B2?}
    OL -->|yes| LOW[confidence = low\npublished F1 = 0.68\nat this boundary]
    OL -->|no| SP{spread}
    SP -->|≤ 1| HIGH[confidence = high]
    SP -->|= 2| MED[confidence = medium]
    SP -->|≥ 3| LOW2[confidence = low\ndimensions inconsistent]
```

`confidence` is stored in `resultJson` alongside `overallLevel` and surfaced in the UI as:
- **Card**: amber `⚠ Review` badge (low) or grey `⚠ Mixed` badge (medium)
- **Detail**: contextual banner explaining the specific reason

## Gap-to-next-level guidance

After `computeConfidence`, `computeNextLevelGuidance` synthesizes a holistic "what's holding you back from the next level" paragraph — sourced from the English team's own manual rubric. It picks the 2–3 lowest-*scoring* dimensions (numeric score, for finer tie-breaking than CEFR band alone) and joins their own `nextLevelGuidance` sentences.

This is computed in code, not via a third LLM call: the delivery and content calls run in parallel with no shared context, so nothing is positioned to write a cross-dimension synthesis directly, and a synthesis call would add latency/cost/another failure point to a pipeline chosen specifically for speed and accuracy. Dimensions missing `nextLevelGuidance` (e.g. from the legacy single-call pipeline) are skipped; the result is `undefined` if no dimension has it.

`nextLevelGuidance` is stored in `resultJson` alongside `overallLevel` and `confidence`.

## Error handling

Raw infrastructure errors are never exposed to the UI. The `toUserError` function in `assessment.ts` maps specific error patterns to safe messages:

| Error pattern | UI message |
|--------------|-----------|
| `signature / secret access key` | Storage credentials are invalid |
| `Access Denied` | Storage access denied |
| `User not found` (OpenRouter) | AI provider credentials are invalid |
| `rate limit` | AI provider rate limit reached |
| `ffmpeg` | Audio extraction failed |
| Anything else | Assessment failed — please try again |

The full error (message + stack + `responseBody`) is always logged to `console.error` with the assessment ID prefix: `[assess:<id>] FAILED — …`

## SSE event sequence

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Server
    B->>S: POST /api/assess/r2
    S-->>B: data: {"stage":"created","assessmentId":"…"}
    S-->>B: data: {"stage":"extracting_audio"}
    S-->>B: data: {"stage":"assessing"}
    S-->>B: data: {"stage":"done","result":{…}}
    note over S: finally: deleteObject from R2
```

On error the server emits `data: {"error":"…"}` instead of `done`, then the `finally` block still runs cleanup.
