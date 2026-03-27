import { Hono } from 'hono'
import type { HonoEnv } from '../types/index'
import {
  handleListRecordings,
  handleGetTranscript,
  handleGetDownload,
  handleGetAnalysis,
} from '../handlers/grain'

const app = new Hono<HonoEnv>()

app.post('/grain/recordings', handleListRecordings)
app.get('/grain/recordings/:id/transcript', handleGetTranscript)
app.get('/grain/recordings/:id/download', handleGetDownload)
app.get('/grain/recordings/:id/analysis', handleGetAnalysis)

export default app
