# Remove Language Detection — Shaping Notes

## Scope

Delete the English/Spanish word-frequency detection from the Grain integration. The EN/ES/?? badge in the recording picker is removed. Participation stats remain.

## Decisions

- `analyzeTranscript()` kept but simplified — it still provides useful speaker breakdown data
- `Language:` header filter in `NewAssessmentDialog.tsx` retained — it strips Grain metadata from the transcript before LLM processing, unrelated to detection display
- No database migration needed — language was never persisted (computed on the fly from transcript)

## Context

- **Visuals:** None
- **References:** `grain.ts`, `GrainRecordingPicker.tsx`, `grain.test.ts`
- **Product alignment:** Simplification; no user-facing value lost
