# SSE Event Format

All SSE events are JSON in the `data:` field. No named SSE `event:` types.

```jsonc
// Progress stages
{ "stage": "extracting_audio" }
{ "stage": "assessing" }

// Debug (opt-in)
{ "stage": "debug", "message": "[HH:MM:SS.mmm] ..." }

// Completion
{ "stage": "done", "result": { ... } }

// Error
{ "error": "message" }
```

- Single JSON parse on client — no multiple event listeners
- New stages can be added without changing SSE plumbing
- Client checks `error` first, then switches on `stage`
- Debug messages include timestamp prefix `[HH:MM:SS.mmm]`
