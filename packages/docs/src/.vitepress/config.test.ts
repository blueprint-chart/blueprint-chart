// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import config from './config'

interface EmittingPlugin {
  name: string
  generateBundle: () => void
}

describe('docs site', () => {
  it('holds the map files in its build', () => {
    const plugins = config.vite?.plugins as unknown as EmittingPlugin[]
    const geo = plugins.find(({ name }) => name === 'vite-plugin-geo')
    const emitFile = vi.fn()
    geo?.generateBundle.call({ emitFile })
    expect(emitFile).toHaveBeenCalledWith(expect.objectContaining({ fileName: 'geo/world-countries.json' }))
  })
})
