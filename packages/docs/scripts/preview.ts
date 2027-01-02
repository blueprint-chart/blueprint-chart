import { join } from 'node:path'
import { serve } from 'vitepress'

const root = join(import.meta.dirname, '..', 'src')
const { server } = await serve({ root, port: 4445 })

// The previews run in sandboxed frames, which only read files that any origin can read.
// GitHub Pages sends this header too.
server.prependListener('request', (_request, response) => {
  response.setHeader('Access-Control-Allow-Origin', '*')
})
