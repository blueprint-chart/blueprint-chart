import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

const GEO_DIR = fileURLToPath(new URL('../../lib/geo', import.meta.url))

/** Serves the basemaps of the lib under `geo/`, as plain files kept out of every JS bundle. */
export default function geoPlugin(): Plugin {
  const fileNames = readdirSync(GEO_DIR)

  return {
    name: 'vite-plugin-geo',

    configureServer(server) {
      server.middlewares.use('/geo', (request, response, next) => {
        const [path] = (request.url ?? '').split('?')
        const fileName = fileNames.find(name => path === `/${name}`)
        if (!fileName) {
          next()
          return
        }
        const source = readFileSync(join(GEO_DIR, fileName))
        response.setHeader('Content-Type', 'application/json')
        // A sandboxed embed has no origin of its own, so its requests are cross-origin.
        response.setHeader('Access-Control-Allow-Origin', '*')
        response.end(source)
      })
    },

    generateBundle() {
      for (const fileName of fileNames) {
        const source = readFileSync(join(GEO_DIR, fileName))
        this.emitFile({ type: 'asset', fileName: `geo/${fileName}`, source })
      }
    },
  }
}
