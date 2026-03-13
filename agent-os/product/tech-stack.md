# Tech Stack

## Frontend

- **React 19** with Vite
- **TanStack Router** — file-based routing, auto-generates `src/routeTree.gen.ts`
- **TanStack Query** — server state management
- **shadcn/ui** (Radix + nova preset) — component library
- **Tailwind v4** — styling, configured via CSS imports (no config file)
- **Lucide React** — icons

## Backend

- **Hono** on `@hono/node-server` — API server (port 8082)
- **Vercel AI SDK** (`ai`, `@ai-sdk/openai`, `@ai-sdk/google`) — LLM integration
- **ffmpeg-static** + **fluent-ffmpeg** — video-to-audio extraction
- SSE via `hono/streaming` (`streamSSE`)

## Database

N/A — no persistence layer. Model selection stored in browser localStorage.

## Other

- **pnpm** — package manager
- **TypeScript** — end-to-end
- **Vite proxy** — `/api` routes forwarded to Hono server in dev
- Path aliases: `@/*` → `./src/*`
