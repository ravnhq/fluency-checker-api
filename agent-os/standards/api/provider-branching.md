# Provider Branching

Provider-specific logic (google, openai) currently lives inline in the endpoint handler.

```ts
if (provider === 'google') {
  // native audio + transcript
} else {
  // transcript-only (openai)
}
```

- OK for 2 providers — extract into separate modules when adding a 3rd
- Each branch handles its own model instantiation and prompt format
- Provider type comes from `src/lib/model-config.ts` (shared frontend/backend)
- Google sends audio bytes; OpenAI uses transcript only
