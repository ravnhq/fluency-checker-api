# Assess Route Split & Model Validation

## Context

`POST /api/assess` mixes three flows in one 187-line handler, dispatched by content-type sniffing and `body.sourceType`. Model IDs are accepted as any non-empty string despite `ALLOWED_PREFIXES` already existing in the codebase.

## Critical Files

- `src/server/handlers/assess.ts` — to be deleted and replaced
- `src/server/routes/assess.ts` — rewired to three sub-routes
- `src/server/lib/validation.ts` — model schema tightened
- `src/server/services/models.ts` — `ALLOWED_PREFIXES` exported for reuse
- `src/frontend/features/assessments/hooks/useAssessments.ts` — call sites updated

---

## Tasks

### Task 1: Save spec documentation

Create `agent-os/specs/2026-04-02-0000-assess-route-split-model-validation/` with `plan.md` and `shape.md`.

---

### Task 2: Export `ALLOWED_PREFIXES` from `services/models.ts`

Currently unexported. Add `export` so `validation.ts` can import it without a circular dependency.

```ts
export const ALLOWED_PREFIXES = [ ... ]
```

---

### Task 3: Tighten model validation in `validation.ts`

Import `ALLOWED_PREFIXES` and replace `model: z.string().min(1)` in all three schemas:

```ts
import { ALLOWED_PREFIXES } from '../services/models'

const modelSchema = z
  .string()
  .min(1)
  .refine((m) => ALLOWED_PREFIXES.some((p) => m.startsWith(p)), {
    message: 'Model is not supported',
  })
```

Apply to: `AssessFormSchema`, `AssessR2FormSchema`, `GrainAssessSchema`.

Also drop `sourceType: z.literal('grain')` from `GrainAssessSchema` — the route URL now provides that context.

---

### Task 4: Create three dedicated handler files

**`src/server/handlers/assess-r2.ts`** — extracted R2 flow from `handleAssess`:

- Parses JSON body, calls `validateAssessR2Form`
- Calls `consumeUploadIntent` → 403 if null
- Inserts assessment, streams via `runR2Assessment`

**`src/server/handlers/assess-grain.ts`** — extracted Grain flow:

- Parses JSON body, calls `validateGrainAssess`
- Gets grain token → 400 if missing
- Fetches transcript → 502 if Grain fails, 400 if empty
- Inserts assessment, streams via `runGrainAssessment`

**`src/server/handlers/assess-multipart.ts`** — extracted legacy flow:

- Parses `formData`, calls `validateAssessForm`
- Inserts assessment, streams via `runMultipartAssessment`

Delete `src/server/handlers/assess.ts`.

---

### Task 5: Rewire `routes/assess.ts`

```ts
import { Hono } from 'hono'
import type { HonoEnv } from '../types/index'
import { handleAssessR2 } from '../handlers/assess-r2'
import { handleAssessGrain } from '../handlers/assess-grain'
import { handleAssessMultipart } from '../handlers/assess-multipart'

const app = new Hono<HonoEnv>()

app.post('/assess/r2', handleAssessR2)
app.post('/assess/grain', handleAssessGrain)
app.post('/assess/multipart', handleAssessMultipart)

export default app
```

---

### Task 6: Update frontend call sites

In `src/frontend/features/assessments/hooks/useAssessments.ts`:

- Grain `fetch('/api/assess', ...)` → `fetch('/api/assess/grain', ...)`
  Remove `sourceType: 'grain'` from the request body.
- R2 `fetch('/api/assess', ...)` → `fetch('/api/assess/r2', ...)`

---

### Task 7: Update tests

**`src/server/handlers/assess-r2.test.ts`** (rename from `assess.test.ts`):

- Keep existing 3 ownership/expiry tests
- Add: valid model passes, unsupported model returns 400

**`src/server/handlers/assess-grain.test.ts`** (new):

- Missing grain token → 400
- Valid model passes, unsupported model → 400

**`src/server/lib/validation.test.ts`** (extend existing):

- `validateAssessR2Form`: accepted model prefix → passes, unknown model → throws 400
- `validateGrainAssess`: same
- `validateAssessForm`: same

Delete `src/server/handlers/assess.test.ts` once replaced.

---

## Verification

```bash
pnpm test        # all tests pass
pnpm tsc --noEmit
```

Manual smoke:

1. Upload a recording → `/api/assess/r2` starts SSE stream
2. Submit unsupported model string → 400 "Model is not supported"
3. Grain assessment → `/api/assess/grain` works end to end
4. Hit old `/api/assess` → 404 (not found)
