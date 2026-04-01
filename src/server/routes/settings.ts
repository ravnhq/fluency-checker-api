import { Hono } from 'hono'
import type { HonoEnv } from '../types/index'
import {
  handleGetSettings,
  handlePutSettings,
  handleVerifyGrain,
} from '../handlers/settings'

const app = new Hono<HonoEnv>()

app.get('/settings', handleGetSettings)
app.put('/settings', handlePutSettings)
app.post('/settings/verify-grain', handleVerifyGrain)

export default app
