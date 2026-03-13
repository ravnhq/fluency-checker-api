import { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import { generateText } from 'ai'
import { openai } from '@ai-sdk/openai'
import { google } from '@ai-sdk/google'
import { formatBytes } from '../../src/lib/format'
import { validateAssessForm } from '../lib/validation'
import { buildSystemPrompt } from '../lib/prompt'
import { extractAudioFromVideo } from '../lib/audio'
import { dbg } from '../lib/sse'

const app = new Hono()

/** Strip markdown code fences and extract JSON from LLM response text */
function extractJSON(text: string): unknown {
  // Try to find JSON in <assessment> tags first (Google path)
  const tagMatch = text.match(/<assessment>([\s\S]*?)<\/assessment>/)
  const raw = tagMatch ? tagMatch[1].trim() : text.trim()

  // Strip markdown code fences if present
  const fenceMatch = raw.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/m)
  const jsonStr = fenceMatch ? fenceMatch[1].trim() : raw

  return JSON.parse(jsonStr)
}

app.post('/assess', async (c) => {
  const formData = await c.req.formData()
  const { file, transcript, provider, model, candidateName, debug } = validateAssessForm(formData)

  console.log(`[assess] provider=${provider} model=${model} file=${file.name} (${formatBytes(file.size)}) debug=${debug}`)

  const systemPrompt = buildSystemPrompt(candidateName)

  return streamSSE(c, async (stream) => {
    const log = (msg: string) => (debug ? dbg(stream, msg) : Promise.resolve())

    try {
      await log(`START provider=${provider} model=${model} file="${file.name}" ${formatBytes(file.size)} type=${file.type}`)

      let responseText: string
      let transcriptOut: string

      if (provider === 'google') {
        const audioBytes = await extractAudioFromVideo(file, stream, log)

        await stream.writeSSE({ data: JSON.stringify({ stage: 'assessing' }) })
        await log(`sending ${formatBytes(audioBytes.byteLength)} audio + transcript (${transcript.length} chars) to ${model}…`)

        const t0 = Date.now()
        const { text, usage } = await generateText({
          model: google(model),
          messages: [
            {
              role: 'user',
              content: [
                { type: 'file', data: audioBytes, mediaType: 'audio/mpeg' },
                {
                  type: 'text',
                  text: `Transcript:\n${transcript}\n\n${systemPrompt}`,
                },
              ],
            },
          ],
        })
        await log(`${model} responded in ${Date.now() - t0}ms — tokens: ${usage.inputTokens ?? '?'} in / ${usage.outputTokens ?? '?'} out`)

        transcriptOut = transcript
        responseText = text
      } else {
        // OpenAI: transcript-only
        await stream.writeSSE({ data: JSON.stringify({ stage: 'assessing' }) })
        await log(`sending transcript (${transcript.length} chars) to ${model}…`)

        const t0 = Date.now()
        const { text, usage } = await generateText({
          model: openai(model),
          system: systemPrompt,
          prompt: `Call transcript:\n\n${transcript}`,
        })
        await log(`${model} responded in ${Date.now() - t0}ms — tokens: ${usage.inputTokens ?? '?'} in / ${usage.outputTokens ?? '?'} out`)

        transcriptOut = transcript
        responseText = text
      }

      // Parse structured JSON from LLM response
      const assessment = extractJSON(responseText)

      await stream.writeSSE({
        data: JSON.stringify({
          stage: 'done',
          result: { transcript: transcriptOut, assessment, provider, model, candidateName },
        }),
      })
    } catch (err) {
      if (debug) await dbg(stream, `ERROR: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`)
      await stream.writeSSE({
        data: JSON.stringify({ error: err instanceof Error ? err.message : 'Assessment failed' }),
      })
    }
  })
})

export default app
