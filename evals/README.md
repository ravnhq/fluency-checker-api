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
    transcript-b1.txt     # Realistic B1-level interview (software dev)
    transcript-b2.txt     # Realistic B2-level interview (software dev)
  prompts/
    system.txt            # Promptfoo system prompt template (Nunjucks vars)
  cefr-schema.eval.ts     # Schema validity tests (all dimensions, score ranges)
  cefr-level.eval.ts      # Calibration tests (±1 level tolerance, no inflation)
  promptfooconfig.yaml    # Multi-model comparison across Gemini / GPT-4o
```

## Two eval approaches

### Vitest evals (`pnpm eval`)

Runs TypeScript tests against real models. Tests assert:

- All 9 dimension keys are present in the JSON response
- Each dimension's numeric score falls within the correct range for its level
- `computeOverallLevel` (median) is consistent with dimension scores
- Summaries are non-empty (> 50 chars)
- Overall level is within ±1 of expected for each fixture transcript
- No inflation to C1+ for a B1-level candidate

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
