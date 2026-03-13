# Debug Mode

SSE debug logging is controlled by `debug` form field.

- Default to **on in development**, off in production
- Debug events use `{ stage: 'debug', message }` — same SSE stream as processing events
- Messages are timestamped: `[HH:MM:SS.mmm] description`
- Log: timing (ms), ffmpeg stderr, model token usage, byte sizes
- Never log secrets, API keys, or full request bodies
- Use the `dbg()` helper which writes to both console and SSE
