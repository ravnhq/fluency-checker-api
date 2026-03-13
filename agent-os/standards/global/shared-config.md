# Shared Config & Types

## Model Catalog

`src/lib/model-config.ts` is the single source of truth for providers and models.

- Both frontend and server import from this file
- Add new providers/models here first — never hardcode model IDs elsewhere
- Server may also accept models via env vars as overrides
- Exports: `Provider`, `ModelOption`, `ProviderConfig`, `PROVIDERS`, `ModelConfig`, `DEFAULT_CONFIG`

## localStorage Persistence

All persisted configs must validate stored values against current catalog/schema on load.

```ts
function load(): ModelConfig {
  const raw = localStorage.getItem(KEY)
  const parsed = JSON.parse(raw)
  // Validate against catalog — fall back to defaults if stale
  if (!PROVIDERS[parsed.provider]) return DEFAULT_CONFIG
  return validModel ? parsed : { ...parsed, model: firstModel }
}
```

- Storage key convention: `el-<config-name>` (e.g., `el-model-config`)
- Always handle `JSON.parse` failures with try/catch
- Fall back to `DEFAULT_CONFIG` for invalid/missing data

## Path Aliases

- `@/*` and `#/*` both resolve to `./src/*`
- **Prefer `@/`** for consistency with shadcn conventions
- Configured in `tsconfig.json` and `package.json#imports`
