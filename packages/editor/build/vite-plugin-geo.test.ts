// @vitest-environment node
import { createServer, type ViteDevServer } from 'vite'
import geoPlugin from './vite-plugin-geo'

describe('geo plugin', () => {
  it('emits the basemaps as plain files under geo/', () => {
    const emitFile = vi.fn()
    const { generateBundle } = geoPlugin() as unknown as { generateBundle: () => void }
    generateBundle.call({ emitFile })
    expect(emitFile).toHaveBeenCalledWith(expect.objectContaining({ type: 'asset', fileName: 'geo/world-countries.json' }))
  })

  describe('in dev', () => {
    let server: ViteDevServer
    let origin: string

    beforeAll(async () => {
      server = await createServer({ configFile: false, logLevel: 'silent', plugins: [geoPlugin()], server: { port: 0, host: '127.0.0.1' } })
      await server.listen()
      const address = server.httpServer?.address()
      origin = typeof address === 'object' ? `http://127.0.0.1:${address?.port}` : ''
    })

    afterAll(() => server.close())

    it('serves a basemap', async () => {
      const response = await fetch(`${origin}/geo/world-countries.json`)
      const topology = await response.json()
      expect(topology.type).toBe('Topology')
    })

    it('lets a sandboxed frame read a basemap', async () => {
      const response = await fetch(`${origin}/geo/world-countries.json`)
      expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*')
    })

    it('serves nothing else', async () => {
      const response = await fetch(`${origin}/geo/missing.json`)
      const body = await response.text()
      expect(body).not.toContain('Topology')
    })
  })
})
