# Evals

Prompt quality evaluation suite for the CEFR assessment pipeline. Tests run against live OpenRouter models — no mocking, no fixtures for LLM responses.

## Setup

Copy `.env.example` to `.env` and set `OPENROUTER_API_KEY`. That's the only variable required for evals.

## Commands

| Command             | What it does                                       |
| ------------------- | -------------------------------------------------- |
| `pnpm eval`         | Vitest structural + calibration evals (single run) |
| `pnpm eval:watch`   | Same, in watch mode                                |
| `pnpm eval:compare` | promptfoo multi-model comparison (web report)      |
| `pnpm eval:view`    | Open the promptfoo web UI                          |

## Structure

```
evals/
  vitest.config.ts        # Separate Vitest config — no Docker, no DB
  lib/
    runner.ts             # Thin OpenRouter wrapper + helper types
  fixtures/
    transcript-b1.txt     # Roberto — real B1 Preliminary for Schools speaking-test
                           # candidate, official Cambridge English sample video;
                           # turns spliced from scattered segments across the
                           # recording (interview-b1.mp3, audio-only)
    transcript-b1-simone.txt # Simone — second candidate from the same speaking-test
                           # video as Roberto above (interview-b1-simone.mp3)
    transcript-b2.txt     # Victoria — real B2 First speaking-test candidate,
                           # official Cambridge English sample video; turns
                           # spliced from scattered segments across the
                           # recording (interview-b2.mp3, audio-only)
    transcript-b2-edward.txt # Edward — second candidate from the same
                           # speaking-test video as Victoria above
                           # (interview-b2-edward.mp3)
    transcript-c1.txt     # Raphael — real C1 Advanced speaking-test candidate,
                           # official Cambridge English sample video; turns
                           # spliced from scattered segments across the
                           # recording (interview-c1.mp3, audio-only)
    transcript-c1-maud.txt # Maud — second candidate from the same speaking-test
                           # video as Raphael above (interview-c1-maud.mp3)
    transcript-c2.txt     # Rodrigo — real C2 Proficiency speaking-test
                           # candidate, official Cambridge English sample
                           # video; turns spliced from scattered segments
                           # across the recording (interview-c2.mp3, audio-only)
    transcript-c2-ollin.txt # Ollin — second candidate from the same
                           # speaking-test video as Rodrigo above
                           # (interview-c2-ollin.mp3)
    transcript-native.txt  # Native speaker, expected ceiling C2 — one speaker's turns
                            # extracted from a multi-person Grain meeting export; audio
                            # trimmed to that speaker's continuous monologue segment
                            # (interview-native-trimmed.mp4) to avoid crosstalk
    transcript-native2.txt # Second native-speaker sample, same extraction approach
                            # (interview-native2-trimmed.mp4)
    transcript-obed.txt    # Non-native C1+ speaker (Obed Diaz), same source meeting as
                            # transcript-native.txt — turns are scattered across the
                            # recording rather than one monologue, so audio was spliced
                            # from his 15 individual segments into one clip
                            # (interview-obed-trimmed.mp3, audio-only — no video needed)
  prompts/
    system.txt            # Promptfoo system prompt template (Nunjucks vars)
  cefr-schema.eval.ts     # Schema validity tests (all dimensions, score ranges)
  cefr-level.eval.ts      # Calibration tests (±1 level tolerance, no inflation)
  promptfooconfig.yaml    # Multi-model comparison across Gemini / GPT-4o
```

## Two eval approaches

### Vitest evals (`pnpm eval`)

Runs TypeScript tests against real models. Tests assert:

- All required dimension keys are present (9 for single-call, 11 for dual — the two extra, `professionalCommunication`/`discourseManagement`, only exist in the dual pipeline's content call)
- Each dimension's numeric score falls within the correct range for its level
- `computeOverallLevel` (median) is consistent with dimension scores
- Summaries are non-empty (> 50 chars); dual pipeline dimensions also have non-empty `nextLevelGuidance`
- Overall level is within ±1 of expected for each fixture transcript
- No inflation to C1+ for a B1/B2-level candidate; symmetrically, no deflation below B2 for a C1/C2/native-speaker candidate

Evals are isolated in `evals/` — no Docker, no DB, no ffmpeg. Only `OPENROUTER_API_KEY` is needed.

### promptfoo comparison (`pnpm eval:compare`)

Runs the same recordings across multiple models (Gemini 3 Flash, Gemini 3.1 Pro, GPT Audio, GPT Audio Mini) and compares:

- Schema validity assertions (is-json, all dimensions, scores in range)
- Anti-inflation checks (no C1/C2 for B1 transcript)
- LLM-rubric grading (judge model evaluates calibration quality)
- `select-best` assertion to rank which model follows evidence requirements best

Results viewable at `http://localhost:15500` after running `pnpm eval:view`.

## Adding fixtures

Add `.txt` files to `evals/fixtures/`. Reference them in `promptfooconfig.yaml` with `file://fixtures/your-file.txt` and in Vitest evals with `readFileSync(resolve(import.meta.dirname, 'fixtures/your-file.txt'))`.

## Models tested

Defined in `cefr-schema.eval.ts` and `cefr-level.eval.ts`:

- `google/gemini-3-flash-preview`
- `google/gemini-3.1-pro-preview`
- `openai/gpt-audio`

promptfoo also includes `openai/gpt-audio-mini` for cost comparison.

To add a model, append its OpenRouter ID to the `MODELS` array in both eval files.
