# CEFR Assessment with LLMs — Research Reference & Project Recommendations

### Fluency Checker Engineering Reference · April 2026

---

## What this document is

A practical summary of the research behind automated CEFR scoring using multimodal LLMs, covering the architectural decisions that move accuracy and the ones that don't. Each section references the source studies directly.

---

## Table of Contents

1. [The Accuracy Baseline](#1-the-accuracy-baseline)
2. [The Single Biggest Lever: Calibration Examples](#2-calibration-examples)
3. [Analytic vs Holistic Scoring](#3-analytic-vs-holistic)
4. [The Audio-Transcript Problem](#4-the-audio-transcript-problem)
5. [What Acoustic Features Actually Predict CEFR](#5-acoustic-features)
6. [Known Failure Modes and Biases](#6-failure-modes-and-biases)
7. [What Production Systems Do (Duolingo, ETS, Cambridge)](#7-production-systems)
8. [Recommendations for Fluency Checker](#8-recommendations-for-fluency-checker)
9. [Reference Index](#9-reference-index)

---

## 1. The Accuracy Baseline

Human raters don't perfectly agree with each other. The standard metric is **QWK (Quadratic Weighted Kappa)** — agreement weighted to penalize large disagreements more than small ones. Published benchmarks:

| System                                 | QWK        | Context                          |
| -------------------------------------- | ---------- | -------------------------------- |
| Human vs Human                         | 0.85–0.90  | CEFR essay rating                |
| Duolingo's production scorer (XGBoost) | 0.84       | Essay, feature-engineered        |
| GPT-4 with calibration examples        | 0.81       | Essay, best-case prompt          |
| GPT-4 zero-shot                        | ~0.50      | Essay, no examples               |
| Gemini/multimodal on speaking          | ~0.75–0.80 | Target for a well-built pipeline |
| Cambridge Speak & Improve SOTA         | RMSE 0.383 | Spontaneous L2 speech            |

The key insight: **zero-shot LLM scoring barely beats a length baseline**. The gap between 0.50 and 0.81 is entirely closed by prompt engineering — specifically, calibration examples. Everything else is incremental.

> **Sources:** Yancey et al. (2023) — BEA Workshop, ACL Anthology `2023.bea-1.49` · Speak & Improve Challenge 2025 — arXiv `2412.11985`

---

## 2. Calibration Examples

**The single change that matters most.**

Yancey et al. (2023) ran the most directly applicable benchmark: they tested GPT-4 on Duolingo's CEFR-labeled essay dataset with progressively richer prompts. Results:

- Zero-shot (no examples): QWK ~0.50
- With rubric descriptions only: modest improvement
- With **one labeled example per CEFR level**: QWK **0.81**
- With more than one example per level: negligible further gain

The conclusion is unusually clean for ML research: **one anchor example per level is the optimum**. More examples don't help and can introduce ordering bias (the model weights examples near the top of the prompt more heavily).

**Why it works:** LLMs have a prior about what "B2" means that's calibrated to internet text, not to your specific domain (professional interview speech from non-native speakers). The calibration examples re-anchor that prior to your actual distribution. Descriptive rubrics help but can't fully replace concrete examples because they leave too much interpretive latitude.

**Anchor example format:**

- 3–5 sentences of actual candidate speech (transcript excerpt)
- The correct CEFR label per dimension (not just overall)
- One sentence explaining _why_ it's that level

> **Sources:** Yancey et al. (2023) — `aclanthology.org/2023.bea-1.49` · Lu et al. "Fantastically Ordered Prompts" (ordering bias) · arXiv `2411.18924` (few-shot selection study)

---

## 3. Analytic vs Holistic Scoring

**Scoring dimensions separately beats asking for one overall level.**

The research on this is consistent across multiple benchmarks. The technique is called **Multi-Trait Specialization (MTS)**: instead of asking the model for a single holistic score, ask it to evaluate one trait at a time, then aggregate.

Results from Kucia et al. (2025, arXiv `2604.00259`) on TOEFL11 and ASAP datasets:

- MTS vs holistic: **+0.437 QWK on TOEFL11, +0.355 on ASAP**

That's a large, consistent gain. The reason is straightforward: a single call forces the model to balance competing instructions simultaneously ("use audio for fluency, use transcript for grammar"), which diffuses attention. Separate calls let each evaluation focus on its specific evidence source.

**An important nuance from the same study:** LLMs are systematically harsher than humans on grammar and more generous on coherence. If you combine sub-scores with equal weighting, the grammar harshness will drag overall levels down unfairly. Per-dimension calibration (or at minimum, de-weighting grammar slightly) compensates for this.

**For Fluency Checker specifically**, the dimensions split naturally by evidence source:

| Dimension                                 | Primary evidence   |
| ----------------------------------------- | ------------------ |
| Pronunciation, Fluency, Accent            | Audio only         |
| Vocabulary, Grammar, Coherence            | Transcript primary |
| Interaction, Pragmatics, Task Achievement | Both               |

> **Sources:** Kucia et al. (2025) — arXiv `2604.00259` · Banno et al. (2024) — arXiv `2404.18557` · MTS analytic scoring literature

---

## 4. The Audio-Transcript Problem

**This is the most critical finding for Fluency Checker's architecture.**

A 2025 study by Gadhia et al. — "When Audio-LLMs Don't Listen" (arXiv `2602.11488`) — tested what happens when the audio and transcript contain conflicting information. They measured how often the model chose to follow the transcript over the audio (Text Dominance Ratio, TDR).

Results for Gemini 2.0 Flash:

| Condition                                     | TDR (transcript wins) |
| --------------------------------------------- | --------------------- |
| Text vs Text conflict                         | 1.6%                  |
| Audio vs Transcript conflict                  | **16.6%**             |
| "Transcribe first, then evaluate" instruction | **33.0%**             |

**Gemini ignores the audio in favor of the transcript roughly 1 in 6 times**, and instructing it to transcribe before evaluating doubles that rate.

**Why this matters for CEFR specifically:** The dimensions that most differentiate adjacent levels — fluency (pause patterns, speech rate), pronunciation (phoneme accuracy, word stress), accent (L1 interference) — are exactly the ones that live in the audio. A candidate who says "responsable" will have the ASR correct it to "responsible" in the transcript. If Gemini anchors on the transcript, it scores the corrected word, not the mispronounced one.

A follow-up study (EACL 2026, same group) tested Gemini 2.5 Pro, Qwen-Omni, and others — all showed "consistent lexical dominance... models largely transcribe rather than listen."

**The fix is a framing change in the user message**, not the system prompt:

```
# Current (bad — presents transcript as authoritative)
Transcript:\n${transcript}

# Fixed (frames transcript as fallback)
Auto-generated transcript (ASR output — may contain errors.
For pronunciation, fluency, and accent: trust the audio, not this text):
${transcript}
```

This single change reduced TDR by ~80% in the study.

> **Sources:** Gadhia et al. (2025) — arXiv `2602.11488` · EACL 2026 follow-up (same group) · "Do Audio LLMs Really LISTEN?" — arXiv `2510.10444`

---

## 5. Acoustic Features

Acoustic features and their published correlation with perceived proficiency, across SpeechRater, Versant, and academic studies:

| Feature                           | Correlation with proficiency      | Notes                             |
| --------------------------------- | --------------------------------- | --------------------------------- |
| Speech rate (words/min)           | r ≈ 0.89–0.91                     | Strongest single predictor        |
| Articulation rate (syllables/sec) | r ≈ 0.69                          | Controls for pause time           |
| Mean pause duration               | r ≈ −0.60                         | Longer pauses = lower level       |
| Long-silence ratio                | r ≈ −0.36                         | One of SpeechRater's top features |
| Mean length of run                | Differentiates B1/B2 specifically | How long before the next pause    |
| Filler word rate ("uh", "um")     | Moderate negative correlation     |                                   |
| GOP pronunciation score           | r ≈ −0.44                         | Phoneme accuracy vs. expected     |

**The critical insight:** Fluency and speech-rate features alone explain 50–70% of variance in perceived L2 proficiency across A2–C1. A model that can't access these features — or is distracted from them by a transcript — will struggle to separate adjacent levels.

**Practical implication for Fluency Checker:** Gemini _can_ observe these from raw audio, but only when not anchored to text. Injecting pre-computed acoustic metrics as structured numbers in the prompt is an additional safeguard — it makes these features explicit and harder to ignore.

**Fluency Checker already has the video file and ffmpeg-static in the pipeline** (used for audio extraction before the LLM call). That same ffmpeg step can be extended to compute acoustic features from the candidate-only audio segment — no new dependency needed.

The approach is a two-step server-side pipeline:

**Step 1 — parse the WebVTT and identify the candidate speaker**

The Grain WebVTT uses named speaker tags (`<v Speaker Name>`), so the first step is parsing the cues and identifying which speaker is the candidate. The candidate is typically whoever has the most total speaking time — the interviewer asks questions, the candidate answers at length.

```typescript
interface VTTCue {
  speaker: string
  text: string
  start: number // seconds
  end: number // seconds
}

function parseWebVTT(vtt: string): VTTCue[] {
  const cues: VTTCue[] = []
  const blocks = vtt.split(/\n\n+/)

  for (const block of blocks) {
    const lines = block.trim().split('\n')
    const timeLine = lines.find((l) => l.includes('-->'))
    const textLine = lines.find((l) => l.startsWith('<v '))
    if (!timeLine || !textLine) continue

    const [startStr, endStr] = timeLine.split('-->')
    const speakerMatch = textLine.match(/^<v ([^>]+)>(.+)/)
    if (!speakerMatch) continue

    cues.push({
      speaker: speakerMatch[1],
      text: speakerMatch[2].trim(),
      start: parseTimestamp(startStr.trim()),
      end: parseTimestamp(endStr.trim()),
    })
  }
  return cues
}

function parseTimestamp(ts: string): number {
  // Handles both mm:ss.mmm and hh:mm:ss.mmm
  const parts = ts.split(':').map(Number)
  return parts.length === 3
    ? parts[0] * 3600 + parts[1] * 60 + parts[2]
    : parts[0] * 60 + parts[1]
}

// Identify candidate: speaker with most total speaking time
// More reliable than guessing from name — works even if candidateName is unknown
function identifyCandidate(cues: VTTCue[]): string {
  const speakingTime = new Map<string, number>()
  for (const cue of cues) {
    const duration = cue.end - cue.start
    speakingTime.set(
      cue.speaker,
      (speakingTime.get(cue.speaker) ?? 0) + duration,
    )
  }
  // Candidate typically has 60–75% of total speaking time in a job interview
  return [...speakingTime.entries()].sort((a, b) => b[1] - a[1])[0][0]
}
```

**Step 2 — extract candidate-only audio using VTT timestamps**

With the candidate's cues identified, ffmpeg slices those segments from the full recording and concatenates them into a single candidate-only audio file. This is what gets sent to both the LLM and the acoustic feature pipeline — no interviewer speech included.

```typescript
import ffmpegBin from 'ffmpeg-static'
import { execFile } from 'child_process'
import { promisify } from 'util'

const execFileAsync = promisify(execFile)

async function runFfmpeg(args: string[]): Promise<void> {
  await execFileAsync(ffmpegBin!, args)
}

async function runFfmpegStderr(args: string[]): Promise<string> {
  try {
    await execFileAsync(ffmpegBin!, args)
    return ''
  } catch (err: any) {
    // ffmpeg writes its output to stderr even on success
    return err.stderr ?? ''
  }
}

async function extractCandidateAudio(
  inputPath: string,
  cues: VTTCue[],
  candidateName: string,
  outputPath: string,
): Promise<void> {
  const candidateCues = cues.filter((c) => c.speaker === candidateName)

  if (candidateCues.length === 0) {
    throw new Error(`No cues found for speaker: ${candidateName}`)
  }

  // Each candidate turn becomes an atrim segment, all concatenated in order
  // asetpts=PTS-STARTPTS resets timestamps so the concat plays back correctly
  const segments = candidateCues.map(
    (c, i) =>
      `[0:a]atrim=start=${c.start}:end=${c.end},asetpts=PTS-STARTPTS[a${i}]`,
  )
  const inputs = candidateCues.map((_, i) => `[a${i}]`).join('')
  const filter = `${segments.join(';')};${inputs}concat=n=${candidateCues.length}:v=0:a=1[out]`

  await runFfmpeg([
    '-i',
    inputPath,
    '-filter_complex',
    filter,
    '-map',
    '[out]',
    '-ar',
    '16000',
    '-ac',
    '1', // mono 16kHz — matches LLM input spec
    '-acodec',
    'libmp3lame',
    '-q:a',
    '4',
    '-y',
    outputPath,
  ])
}
```

**Edge cases to handle:**

- **Large number of turns:** ffmpeg's `filter_complex` has a command-line length limit. For interviews with >200 candidate turns, split into batches of 100, produce intermediate files, then concat those. In practice most interviews stay well under this limit.
- **Very short cues (<0.3s):** Grain sometimes produces sub-sentence cues during overlapping speech. Filter these out before building the segment list — they add noise without useful signal.
- **Missing speaker name:** If `candidateName` doesn't match any VTT speaker exactly (name mismatch, encoding difference), fall back to `identifyCandidate()` which uses speaking time.

```typescript
// Full extraction entry point — wires together parsing, identification, and extraction
async function prepareCandidateAudio(
  videoPath: string,
  vttContent: string,
  candidateName: string,
  outputPath: string,
): Promise<{
  candidateAudioPath: string
  cues: VTTCue[]
  candidateCues: VTTCue[]
}> {
  const cues = parseWebVTT(vttContent)

  // Filter out very short cues (likely overlap artifacts from Grain)
  const cleanCues = cues.filter((c) => c.end - c.start >= 0.3)

  // Resolve candidate name — exact match first, fall back to speaking time
  const resolvedName = cleanCues.some((c) => c.speaker === candidateName)
    ? candidateName
    : identifyCandidate(cleanCues)

  await extractCandidateAudio(videoPath, cleanCues, resolvedName, outputPath)

  return {
    candidateAudioPath: outputPath,
    cues: cleanCues,
    candidateCues: cleanCues.filter((c) => c.speaker === resolvedName),
  }
}
```

This function is the single entry point before both the LLM call and the acoustic feature pipeline. The returned `candidateAudioPath` replaces the full recording in the Gemini call; the returned `candidateCues` feed into `computeAcoustics()`.

**Step 3 — measure acoustic features from the candidate audio**

ffmpeg's `silencedetect` and `astats` filters extract the features that correlate most strongly with CEFR level without requiring any additional library:

```typescript
async function computeAcoustics(
  candidateAudioPath: string,
  cues: VTTCue[],
  candidateName: string,
) {
  const candidateCues = cues.filter((c) => c.speaker === candidateName)

  // --- From audio signal via ffmpeg ---

  // Silence detection: pauses within candidate speech (intra-turn)
  // Catches hesitations the VTT timestamps can't see
  const silenceLog = await runFfmpegStderr([
    '-i',
    candidateAudioPath,
    '-af',
    'silencedetect=noise=-30dB:duration=0.5',
    '-f',
    'null',
    '-',
  ])
  const silenceDurations = parseSilenceDetect(silenceLog)
  const longSilenceRatio =
    silenceDurations.filter((d) => d > 1.0).length / silenceDurations.length ||
    0

  // RMS energy variance — proxy for intonation range / prosody flatness
  const statsLog = await runFfmpegStderr([
    '-i',
    candidateAudioPath,
    '-af',
    'astats=metadata=1:reset=1',
    '-f',
    'null',
    '-',
  ])
  const rmsVariance = parseRMSVariance(statsLog)

  // --- From VTT timestamps (turn-level, already speaker-separated) ---

  const totalWords = candidateCues.reduce(
    (n, c) => n + c.text.split(' ').length,
    0,
  )
  const totalDuration = candidateCues.reduce((n, c) => n + (c.end - c.start), 0)
  const speechRateWPM = (totalWords / totalDuration) * 60
  const meanRunLength = totalWords / candidateCues.length

  // Filler words from transcript text
  const fillerPattern = /(uh|um|like|you know|sort of|kind of)/gi
  const fillerCount = candidateCues.flatMap(
    (c) => c.text.match(fillerPattern) ?? [],
  ).length
  const fillerRate = (fillerCount / totalDuration) * 60

  return {
    speechRateWPM,
    meanRunLength,
    fillerRate,
    longSilenceRatio,
    rmsVariance,
  }
}
```

The combined output — signal-level features from ffmpeg, turn-level features from the VTT — gets injected before the LLM call:

```
Acoustic measurements (candidate speech only, signal-level analysis):
- Speech rate: 142 words/min  (B1 typical: 90–130, B2: 130–170)
- Mean turn length: 8.3 words
- Within-turn pauses >0.5s: 6  (intra-sentence hesitation count)
- Long silence ratio: 0.18
- Filler words/min: 4.2
- Prosody variance (RMS): low  (flat delivery — relevant for B1/B2 distinction)
Use these to calibrate fluency and pronunciation scoring.
```

The key advantage over VTT-only computation: `silencedetect` catches hesitations _within_ a single VTT cue — a candidate who says "I was... uh... responsible for the team" produces one VTT block but multiple intra-turn pauses that are invisible to timestamp arithmetic. Those within-turn pauses are strong B1 markers.

> **Sources:** ETS SpeechRater v5.0 — Wiley `10.1002/ets2.12198` · Lindh & Eriksson (2022) — Taylor & Francis `10.1080/14015439.2021.1988702` · British Council APTIS study

---

## 6. Failure Modes and Biases

**What LLMs reliably get wrong on CEFR.**

### Middle-range inflation

Without calibration, GPT-4 and Gemini collapse the 6-level scale onto roughly B1–B2. A1 and C2 are classified almost perfectly (C2 precision approaches 1.00 in some studies). The problematic range is B1↔B2, which is also the most commercially important boundary for hiring.

Published F1 scores for German CEFR classification (arXiv `2512.06483`):

| Level  | F1        |
| ------ | --------- |
| A1     | ~0.95     |
| B1     | 0.778     |
| **B2** | **0.681** |
| C2     | ~0.98     |

B2 is the hardest level to classify correctly. This is relevant to Fluency Checker because B2 is typically the threshold between "functional professional English" and "not yet."

### L1/Demographic bias

This is a compliance-grade concern, not just a quality concern. Research findings:

- GPT-4 QWK ranged from **0.89 (Spanish L1) to 0.66 (Telugu L1)** on the same CEFR dataset (Yancey et al.)
- GPT over-rated German L1 writers' essays 42.7% vs 11.3% for Chinese L1 (Shin & Lee 2025)
- GPT can predict a candidate's L1 with 79–86% accuracy from text alone — and those L1 predictions causally affect scores (Kumar et al., PMC11614890)

In hiring contexts in NYC (Local Law 144), EU, and increasingly other jurisdictions, automated tools that influence hiring decisions face legal scrutiny. Per-L1-group QWK tracking is not optional if this product scales.

### Hallucinated quotes

When evidence requirements exist but the model can't find good examples, it invents them. The fix is requiring timestamps alongside quotes — it's harder to hallucinate a timestamp than a text fragment.

> **Sources:** Yancey et al. 2023 · Shin & Lee (2025) · Kumar et al. PMC11614890 · arXiv `2512.06483` · arXiv `2604.00259`

---

## 7. Production Systems

How Duolingo, ETS, and Cambridge have actually built this.

### Duolingo English Test

Scores four sub-constructs: Literacy, Comprehension, Conversation, Production. Each is scored separately, then combined with a trained regression. Pronunciation scoring is based on an intelligibility model — not "does it sound native" but "can a listener understand it" — which correlates 0.82 with expert human ratings (published 2025). Key architectural choice: **audio and text features are kept separate until aggregation**, not mixed in a single model pass.

> Source: Duolingo blog `blog.englishtest.duolingo.com`

### ETS SpeechRater v5.0

Used inside TOEFL iBT Speaking. Scores ~20 features across fluency, pronunciation, vocabulary, and grammar. The strongest individual features are acoustic (long-silence ratio, speech rate). Achieves r ≈ 0.73 with human holistic scores on spontaneous speech. The pronunciation scorer is a separate dedicated model, not a general LLM.

> Source: Wiley `10.1002/ets2.12198`

### Cambridge Linguaskill

Fine-tuned Whisper-based ASR + separate BERT-style model on transcripts. The fine-tuned multimodal approach (Qwen2-Audio-FT, Phi-4-multimodal-FT) achieves **PCC 0.93–0.95** with human CEFR ratings on Linguaskill data — currently the best published result for automated speaking assessment.

The key lesson from all three: **no production system uses a single general LLM for end-to-end scoring**. They all separate the audio processing, feature extraction, and scoring steps.

> Source: arXiv `2508.12591` · arXiv `2505.21148`

---

## 8. Recommendations for Fluency Checker

Based on the research above, here are the concrete changes ordered by impact vs effort.

---

### 🔴 High Impact · Low Effort

#### 1. Fix the transcript framing (one line)

**Current code in `assessment.ts`:**

```typescript
{ type: 'text', text: `Transcript:\n${transcript}` }
```

**Change to:**

```typescript
{ type: 'text', text: `Auto-generated transcript (ASR output — may contain errors. For pronunciation, fluency, and accent dimensions: trust the audio recording, not this text):\n${transcript}` }
```

**Why:** Reduces transcript dominance from ~16–33% to ~3–5% based on the ALME study. Direct accuracy improvement for your three delivery dimensions.

---

#### 2. Add calibration examples to the system prompt — ✅ Done (2026-08-05)

Added a `### Speech Sample Anchors` subsection to all three prompt files
(`system-prompt.txt`, `system-prompt-content.txt`, `system-prompt-delivery.txt`), one excerpt
per CEFR level B1–C2, as part of the top-band-deflation fix (see the eval run from
2026-08-05: all three production models were scoring genuine C1/C2 speakers a full band low).

Source ended up being **official Cambridge Assessment English examiner-commentary PDFs**
rather than a teacher-labeling session — Cambridge publishes these alongside their public
sample speaking-test videos, and they already quote candidate speech verbatim with
per-dimension, per-level rationale in exactly the format this section originally proposed.
Candidates used: Kenza & Mohammed (B1 Preliminary), Kok Wee & Chris (B2 First), Dario & Jackie
(C1 Advanced), Derk & Annick (C2 Proficiency) — all confirmed to have zero overlap with this
repo's own eval fixtures (`evals/fixtures/`), which use a different set of official Cambridge
sample pairs (Roberto/Simone, Victoria/Edward, Raphael/Maud, Rodrigo/Ollin, Obed). Using the
same candidates as prompt exemplars and eval fixtures would have contaminated the eval — it
would stop measuring genuine calibration and start measuring recognition of a memorized example.

Delivery dimensions (pronunciation/fluency/accent/interaction, scored from audio only) used
audio-observable-behavior descriptions from the same official commentary (e.g. "produces
extended stretches of language with very little hesitation," stress/intonation notes) rather
than transcript quotes, since a text excerpt has no acoustic content to anchor pronunciation or
fluency to — pasting one in would have reinforced the exact transcript-dominance failure mode
Fix #1 above exists to prevent.

**Effect on this doc's earlier calibration example** (line ~508): superseded by the
implementation above — it used a synthetic example, not a real one; the shipped version uses
only real, officially-scored excerpts.

---

### 🟡 High Impact · Medium Effort

#### 3. Split into two LLM calls

**Call 1 — audio-only, no transcript:**

```typescript
// Dimensions: pronunciation, fluency, accent, interaction
// No transcript in the user message
messages: [
  { role: 'system', content: buildDeliveryPrompt() },
  {
    role: 'user',
    content: [
      { type: 'file', data: audioBytes, mediaType: 'audio/mpeg' },
      // no transcript here
    ],
  },
]
```

**Call 2 — transcript-primary:**

```typescript
// Dimensions: vocabulary, grammar, coherence, pragmatics, taskAchievement
// Audio optional (include for context, but transcript drives scoring)
messages: [
  { role: 'system', content: buildTextPrompt() },
  { role: 'user', content: [{ type: 'text', text: transcript }] },
]
```

Then merge both results in `computeOverallLevel()`.

**Why:** Eliminates transcript dominance entirely for delivery dimensions. The model can't anchor on text that isn't there. Also makes each call's instructions simpler and more focused.

**Cost:** Refactor `callLLM()` into two functions, split the system prompt, update aggregation logic. ~1–2 days.

---

#### 4. Surface confidence to the hiring manager

Instead of always outputting a single CEFR level, track dimension spread and flag uncertain assessments:

```typescript
function computeConfidence(scores: DimensionScores): 'high' | 'medium' | 'low' {
  const levels = Object.values(scores).map((d) => CEFR_ORDER.indexOf(d.level))
  const spread = Math.max(...levels) - Math.min(...levels)
  if (spread <= 1) return 'high' // all dimensions within 1 level
  if (spread <= 2) return 'medium'
  return 'low' // flag for human review
}
```

Show this in the UI. When confidence is `low` or the overall level is B1/B2 (the hard boundary), surface a "recommend human review" flag.

**Why:** The research shows B2 F1 = 0.68 — the model is wrong 32% of the time at that boundary. Hiding that uncertainty behind a confident label creates a false sense of precision for the hiring manager.

---

### 🟢 Medium Impact · Medium Effort

#### 5. Inject pre-computed acoustic features

Before the LLM call, compute acoustic metrics server-side and inject them as structured context. The pipeline combines two sources: ffmpeg signal-level analysis for features that require the actual audio waveform (intra-turn pauses, prosody), and VTT timestamps for turn-level features (speech rate, filler words). See Section 5 of this document for the full implementation.

The combined output is injected into the user message alongside the filtered transcript:

```typescript
const acoustics = await computeAcoustics(
  candidateAudioPath,
  cues,
  candidateName,
)

const acousticContext = `
Acoustic measurements (candidate speech only, signal-level analysis):
- Speech rate: ${acoustics.speechRateWPM.toFixed(0)} words/min (B1 typical: 90–130, B2: 130–170)
- Mean turn length: ${acoustics.meanRunLength.toFixed(1)} words
- Within-turn pauses >0.5s: ${acoustics.intraTurnPauseCount}
- Long silence ratio: ${acoustics.longSilenceRatio.toFixed(2)}
- Filler words/min: ${acoustics.fillerRate.toFixed(1)}
Use these to calibrate fluency scoring — do not override based on impressions alone.
`
```

**Why:** Makes the most predictive acoustic features (speech rate r=0.89, silence ratio r=−0.36) explicit and hard to ignore, even when the model is tempted to anchor on text. The critical feature VTT timestamps alone can't give you is **intra-turn silence** — hesitations within a single cue — which are strong B1 markers. ffmpeg's `silencedetect` catches those from the signal. Since `ffmpeg-static` is already in the pipeline for audio extraction, this adds a filter pass to an existing step rather than a new dependency.

---

#### 6. Track per-L1 accuracy

Once you have ~100+ labeled assessments, run accuracy metrics grouped by candidate native language. QWK gaps wider than 0.10 between L1 groups are a signal of systematic bias.

```typescript
// In your eval pipeline
const byL1 = groupBy(results, (r) => r.candidateL1)
for (const [l1, group] of Object.entries(byL1)) {
  console.log(`${l1}: QWK=${computeQWK(group)}, n=${group.length}`)
}
```

**Why:** Published research shows QWK varies from 0.66 to 0.89 across L1 groups with identical prompts. At hiring scale, this becomes a legal and ethical issue — particularly under EU AI Act and NYC Local Law 144.

---

#### 7. Expand dimensions to match the English team's manual rubric (implemented)

The English team has been informally grading candidates via a ChatGPT-based rubric that partially extends this pipeline's original 9 dimensions. Two of its categories had no equivalent here: **Professional Communication** (does the candidate communicate — in English — the way an experienced professional in their field would, independent of domain/technical correctness) and **Discourse Management** (managing a _multi-turn_ conversation's structure: transition markers, referencing back, topic-shift signaling — distinct from `coherence`, which scores organizing a _single_ extended turn).

Both were added to the content call only (`contentSchema` / `system-prompt-content.txt`) — they're judged from what's said, not acoustics — with their own A1–C2 descriptors, calibration anchors, and an explicit inflation-trap warning (`professionalCommunication` is easy to over-score for a technically-correct-but-disorganized answer; don't let domain competence bleed into the language score).

The rubric also included a synthesized "what's holding you back from the next level" paragraph drawing on multiple dimensions at once. Rather than a third LLM call (the delivery/content calls run in parallel with no shared context to write this from, and a synthesis call would add latency/cost/another failure point), each `dimensionScore` gained an optional `nextLevelGuidance` field (split out from `summary`'s prose so it's aggregable), and `computeNextLevelGuidance` (`assessment.ts`) picks the 2–3 lowest-scoring dimensions and joins their guidance in code.

The legacy single-call pipeline (`system-prompt.txt` / `singleAssessmentSchema`) was deliberately left at the original 9 dimensions — production always uses `pipeline: 'dual'`, so it stays a stable baseline for eval comparison rather than picking up ongoing dimension changes.

**Calibration status:** eval fixtures exist for B1/B2; C1/C2/native-speaker fixtures are pending (see `evals/README.md`) — expect several rounds of descriptor-wording iteration once those land, same as any new dimension.

---

### Summary Table

| Change                              | Impact          | Effort                 | Do first?      |
| ----------------------------------- | --------------- | ---------------------- | -------------- |
| Fix transcript framing              | High            | 1 line                 | ✅ Done        |
| Add calibration examples            | High            | 1 day (Cambridge PDFs) | ✅ Done        |
| Split into 2 calls                  | High            | 1–2 days               | Soon           |
| Surface confidence/uncertainty      | Medium          | 0.5 days               | Soon           |
| Inject acoustic features            | Medium          | 2–3 days               | Next sprint    |
| Track per-L1 accuracy               | Risk mitigation | 1 day setup            | Before scaling |
| Expand dims per English team rubric | Medium          | 1 day                  | ✅ Done        |

---

## 9. Reference Index

| #   | Study                                                                             | What it tells us                                                | Link                                                |
| --- | --------------------------------------------------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------- |
| 1   | Yancey et al. (2023) — _Rating Short L2 Essays on the CEFR Scale with GPT-4_      | Calibration examples: QWK 0.50 → 0.81                           | `aclanthology.org/2023.bea-1.49`                    |
| 2   | Gadhia et al. (2025) — _When Audio-LLMs Don't Listen_                             | Transcript dominance in Gemini (TDR 16.6–33%)                   | `arxiv.org/abs/2602.11488`                          |
| 3   | Kucia et al. (2025) — _LLM Essay Scoring Under Holistic and Analytic Rubrics_     | MTS analytic scoring +0.437 QWK vs holistic                     | `arxiv.org/abs/2604.00259`                          |
| 4   | Banno et al. (2024) — _Can GPT-4 do L2 analytic assessment?_                      | Sub-dimension scoring, bias patterns                            | `arxiv.org/html/2404.18557`                         |
| 5   | Chien et al. (2025) — _Beyond Modality Limitations_                               | Audio-first multimodal beats transcript-only for delivery       | `arxiv.org/abs/2508.12591`                          |
| 6   | Banno et al. (2025 SLaTE) — _Assessment of L2 Oral Proficiency using Speech LLMs_ | Fine-tuned audio LLMs PCC 0.93–0.95 on Linguaskill              | `isca-archive.org/slate_2025/banno25_slate.pdf`     |
| 7   | ETS SpeechRater v5.0 (Chen et al. 2018)                                           | Acoustic features: silence ratio, speech rate as top predictors | `onlinelibrary.wiley.com/doi/10.1002/ets2.12198`    |
| 8   | Lindh & Eriksson (2022) — _Measuring speaking rate_                               | Speech rate r=0.89–0.91 with perceived proficiency              | `tandfonline.com/doi/10.1080/14015439.2021.1988702` |
| 9   | Duolingo (2025) — _Pronunciation scoring built around intelligibility_            | Intelligibility-based scoring correlates 0.82 with human raters | `blog.englishtest.duolingo.com`                     |
| 10  | Yang et al. (2024) — _Confidence Improves Self-Consistency in LLMs_               | T=0.7 + 5-sample majority vote recovers 40–46% samples needed   | `arxiv.org/abs/2502.06233`                          |
| 11  | arXiv (2025) — _German CEFR LLM classification_                                   | B2 F1=0.68 — hardest level to classify correctly                | `arxiv.org/html/2512.06483`                         |
| 12  | Shin & Lee (2025) / Kumar et al. — L1 bias in LLM scoring                         | QWK 0.66 (Telugu) to 0.89 (Spanish) on same dataset             | `PMC11614890`                                       |
| 13  | arXiv (2025) — _Speak & Improve Corpus 2025_                                      | Best public benchmark for spontaneous L2 speaking assessment    | `arxiv.org/abs/2412.11985`                          |
| 14  | Lu et al. — _Fantastically Ordered Prompts_                                       | Ordering bias in few-shot examples                              | ACL Anthology                                       |
| 15  | arXiv `2510.10444` — _Do Audio LLMs Really LISTEN?_                               | Lexical vs acoustic cue reliance in audio LLMs                  | `arxiv.org/html/2510.10444`                         |

---

_Document compiled April 2026 · Based on published research through early 2026 · For Fluency Checker internal use_
