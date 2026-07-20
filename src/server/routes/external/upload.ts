import { Hono } from 'hono'
import { handleExternalUploadUrl } from '../../handlers/external/upload'

const app = new Hono()

app.get('/upload-url', handleExternalUploadUrl)

export default app
