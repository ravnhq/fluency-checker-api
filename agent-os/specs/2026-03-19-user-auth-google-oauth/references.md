# References

## Google OAuth Setup

- Google Cloud Console: https://console.cloud.google.com/apis/credentials
- Authorized redirect URI (dev): `http://localhost:8082/api/auth/google`
  (Note: `@hono/oauth-providers` uses the initiating route as the redirect URI, not a separate `/callback` path)
- Scopes: `openid email profile`

## Dependencies

- `@hono/oauth-providers` — handles OAuth state/CSRF and token exchange
  - Docs: https://github.com/honojs/middleware/tree/main/packages/oauth-providers

## Env Vars Required

```
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
```
