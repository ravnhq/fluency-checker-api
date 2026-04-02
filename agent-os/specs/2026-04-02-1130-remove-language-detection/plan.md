# Remove English/Spanish Language Detection

## Context

The Grain recording picker displayed an EN/ES/?? badge computed by a word-frequency algorithm. This was low-value: it didn't affect assessment quality or user decisions, and added ~200 lines of word-list code. Removed in favour of simplicity. Participation stats (speaker breakdown) are kept.

## Changes

- `src/server/services/grain.ts` — deleted `SPANISH_WORDS`, `ENGLISH_WORDS`, `detectLanguage()`; removed `language` from `analyzeTranscript()` return type and body
- `src/server/services/grain.test.ts` — removed `detectLanguage` describe block and the language field assertion from `analyzeTranscript` tests
- `src/frontend/features/assessments/types.ts` — removed `language: string` from `GrainRecordingAnalysis`
- `src/frontend/features/assessments/components/GrainRecordingPicker.tsx` — removed `LANGUAGE_LABELS`, `LanguageBadge`, and its JSX usage

## Not changed

- `NewAssessmentDialog.tsx` — `Language:` metadata filter kept (defensive cleanup for LLM input)
- `handlers/grain.ts` — unchanged (response shape flows through `analyzeTranscript`)
- `useGrainAnalysis.ts` — unchanged (type update propagates automatically)

## Verification

- 89 tests pass (6 removed)
- `pnpm tsc --noEmit` clean
- `pnpm check` clean
