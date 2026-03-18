# Temp File Lifecycle

Video processing writes temp files to `os.tmpdir()`.

```ts
const uuid = randomUUID()
const inputPath = join(tmpdir(), `${uuid}-input`)
const outputPath = join(tmpdir(), `${uuid}-output.mp3`)
try {
  // process
} finally {
  await unlink(inputPath).catch(logWarning)
  await unlink(outputPath).catch(logWarning)
}
```

- Name with `randomUUID()` to avoid collisions
- Always clean up in `finally` block
- Log cleanup failures as warnings (don't swallow silently)
- Never leave temp files on error paths
