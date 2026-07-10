# English Coordinator — Documentation Index

English Coordinator is the system Ravn's English coordinator runs the English program from ([PRD](https://github.com/ravnhq/ravn-labs-prds/blob/master/prds/english-coordinator.md)). Its core is an automated English fluency assessment pipeline that evaluates spoken English across 9 CEFR dimensions using multimodal LLMs, streaming results in real time.

## Documents

| Doc | What it covers |
|-----|---------------|
| [Getting Started](./getting-started.md) | **New here? Start here.** Setup, architecture, codebase map, development patterns, next steps, and Railway deployment — all in one place |
| [Engineering Decisions](./engineering.md) | Why the pipeline is built the way it is — ffmpeg 16kHz, dual-call, SSE, generateObject, confidence flagging — grounded in the research |
| [Architecture](./architecture.md) | System design, tech choices, data flow diagrams |
| [Assessment Pipeline](./assessment-pipeline.md) | End-to-end assessment flow, LLM pipeline, dual-call design |
| [Database](./database.md) | Schema, ERD, migration history |
| [API Reference](./api.md) | All endpoints, request/response shapes |
| [Development Guide](./development.md) | Local setup scripts quick reference |
| [LLM Configuration](./llm-configuration.md) | Research-backed accuracy recommendations and improvement roadmap |

## Quick orientation

```mermaid
graph LR
    U[Recruiter] -->|uploads recording| FE[Frontend\nReact + Vite]
    FE -->|/api/assess/r2| BE[Backend\nHono]
    BE -->|streams SSE| FE
    BE -->|GET object| R2[Cloudflare R2]
    BE -->|generateObject| OR[OpenRouter]
    OR -->|Gemini / GPT-Audio| LLM[Multimodal LLM]
    BE -->|store result| DB[(PostgreSQL)]
```

## Core goals

1. **Accuracy** — Match certified human assessors at the B1/B2 boundary (the hardest for automated scoring). See `llm-configuration.md` for the research baseline and improvement roadmap.
2. **Speed** — Return a result while the recruiter is still on the call. The dual-call pipeline runs delivery + content in parallel; typical latency is under 60 s.
3. **Reliability** — `generateObject` with Zod schemas forces structured JSON output; R2 files are always cleaned up in `finally` blocks; errors are sanitised before reaching the UI.
