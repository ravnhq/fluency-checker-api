# Assess Route Split & Model Validation — Shaping Notes

## Scope

Two API design and maintainability improvements:

**A. Split `/assess` into three dedicated endpoints**

`POST /api/assess` currently dispatches three distinct flows inside a single handler (`assess.ts`, 187 lines) using `content-type` sniffing and `body.sourceType`. The flows have no business sharing a route — their auth checks, validation, and cleanup paths are all different.

New endpoints:

- `POST /api/assess/r2` — R2 presigned-upload flow (main path)
- `POST /api/assess/grain` — Grain integration flow
- `POST /api/assess/multipart` — Legacy multipart upload (kept for backward compat in code, not external)

**B. Validate model IDs server-side**

All three validation schemas (`AssessFormSchema`, `AssessR2FormSchema`, `GrainAssessSchema`) accept `model: z.string().min(1)` — any non-empty string passes. `ALLOWED_PREFIXES` already exists in `services/models.ts` and is used to filter `/api/models` responses. The same list should gate model strings at the assess endpoints.

## Decisions

- **Hard rename + frontend update in one PR** — no deprecated alias; `useAssessments.ts` call sites updated alongside the route split. Clean break, no dead code.
- **Static prefix check** — reuse `ALLOWED_PREFIXES` from `services/models.ts`. Always available, no async dependency in the validator, consistent with `/api/models` filtering logic.
- **`sourceType` field removed from Grain payload** — the endpoint URL now disambiguates; no need to send `sourceType: 'grain'` in the body. `GrainAssessSchema` drops the `z.literal('grain')` discriminator.
- **Three handler files, one route file** — `assess.ts` handler deleted; replaced by `assess-r2.ts`, `assess-grain.ts`, `assess-multipart.ts`. Route file registers all three.
- **Existing `assess.test.ts` split** — R2 ownership tests move to `assess-r2.test.ts`; Grain tests go to `assess-grain.test.ts`. Model validation tests added to `validation.test.ts`.

## Context

- **Visuals:** None
- **References:** `src/server/handlers/assess.ts`, `src/server/lib/validation.ts`, `src/server/services/models.ts`, `src/frontend/features/assessments/hooks/useAssessments.ts`
- **Product alignment:** N/A
