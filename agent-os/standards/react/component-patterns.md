# Component Patterns

## Props

Use `type Props = { ... }` at the top of the file. Either `type` or `interface` is fine — be consistent within a file.

```tsx
type Props = {
  transcript: string
  assessment: string
}
```

For hook-derived props, use `ReturnType<>`:

```tsx
type Props = ReturnType<typeof useModelConfig>
```

## Route Components

Route pages use named function declarations with `createFileRoute`:

```tsx
export const Route = createFileRoute('/')({ component: App })

function App() { ... }
```

- Named functions, not arrow functions, for route components
- No default exports — `Route` is the named export

## State Colocation

- All app state lives in route components via `useState`
- Pass state down as props to child components
- No global stores or context providers (keep route-level until unwieldy)
- Custom hooks for persistence logic (e.g., `useModelConfig` for localStorage)

## Component Organization

- `src/components/ui/` — shadcn/ui primitives (auto-generated, rarely edited)
- `src/components/` — feature components that compose UI primitives
- Feature components don't re-export UI primitives
