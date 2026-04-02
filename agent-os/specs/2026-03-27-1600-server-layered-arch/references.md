# References

## Source Files Studied

### `server/routes/assess.ts` (original)

- **Location:** now `src/server/routes/assess.ts` (slimmed) + `src/server/handlers/assess.ts` + `src/server/services/assessment.ts`
- **Key patterns:** SSE streaming with `streamSSE`, three assessment flows (Grain/R2/multipart)

### `server/lib/*.ts` (original)

- **Location:** distributed to `src/server/services/` and `src/server/middleware/`
- **Key patterns:** `SSEStream` type from `hono/streaming`, ffmpeg via `fluent-ffmpeg`

### `server/routes/grain.ts` (original)

- **Location:** now `src/server/routes/grain.ts` + `src/server/handlers/grain.ts` + `src/server/services/grain.ts`
- **Key patterns:** Grain API token lookup, proxy pattern, transcript analysis
