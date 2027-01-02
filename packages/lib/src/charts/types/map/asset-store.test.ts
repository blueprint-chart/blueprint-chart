import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { version } from '../../../../package.json'
import { clearAssets, configureMapSources, forgetFailedAssets, loadAsset, loadBinaryAsset, mapSources, peekAsset, peekBinaryAsset, setAssetLoader } from './asset-store'

const { assetBase: DEFAULT_ASSET_BASE } = mapSources()

const DEFAULT_SOURCES = {
  assetBase: DEFAULT_ASSET_BASE,
  catalogTemplate: '',
  tileJsonUrl: '',
  tileAttribution: '',
  reliefTemplate: '',
  reliefAttribution: '',
}

describe('asset store', () => {
  beforeEach(() => {
    clearAssets()
    setAssetLoader(null)
    configureMapSources(DEFAULT_SOURCES)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('reads the core files of its own version by default', () => {
    expect(DEFAULT_ASSET_BASE).toBe(`https://cdn.jsdelivr.net/npm/@blueprint-chart/lib@${version}/geo/`)
  })

  it('loads once and caches', async () => {
    const loader = vi.fn(async () => ({ ok: 1 }))
    setAssetLoader(loader)
    expect(peekAsset('a.json')).toEqual({ status: 'idle' })
    const [a, b] = await Promise.all([loadAsset('a.json'), loadAsset('a.json')])
    expect(a).toBe(b)
    expect(loader).toHaveBeenCalledTimes(1)
    expect(peekAsset('a.json')).toEqual({ status: 'ready', value: { ok: 1 } })
  })

  it('reports loading while the request is pending', async () => {
    setAssetLoader(async () => ({ ok: 1 }))
    const pending = loadAsset('a.json')
    expect(peekAsset('a.json')).toEqual({ status: 'loading' })
    await pending
  })

  it('records a readable error and never throws from peek', async () => {
    setAssetLoader(async () => {
      throw new Error('404')
    })
    await expect(loadAsset('missing.json')).rejects.toMatchObject({ message: 'Could not load missing.json', cause: new Error('404') })
    expect(peekAsset('missing.json')).toEqual({ status: 'error', error: 'Could not load missing.json' })
  })

  it('asks again for the files that failed, and only for those', async () => {
    const loader = vi.fn(async (path: string) => path === 'a.json' ? { ok: 1 } : Promise.reject(new Error('offline')))
    setAssetLoader(loader)
    await loadAsset('a.json')
    await expect(loadAsset('b.json')).rejects.toThrow()
    forgetFailedAssets()
    expect(peekAsset('a.json').status).toBe('ready')
    expect(peekAsset('b.json').status).toBe('idle')
    await expect(loadAsset('b.json')).rejects.toThrow()
    expect(loader).toHaveBeenCalledTimes(3)
  })

  it('stays cleared when a pending request settles after clearAssets', async () => {
    setAssetLoader(async () => ({ ok: 1 }))
    const pending = loadAsset('a.json')
    clearAssets()
    await pending
    expect(peekAsset('a.json')).toEqual({ status: 'idle' })
  })

  it('default loader fetches base + relative path, and absolute URLs untouched', async () => {
    const fetchStub = vi.fn(async (_url: string) => new Response('{"ok":1}'))
    vi.stubGlobal('fetch', fetchStub)
    configureMapSources({ assetBase: 'https://x/geo/' })
    await expect(loadAsset('a.json')).resolves.toEqual({ ok: 1 })
    await loadAsset('https://y/b.json')
    const urls = fetchStub.mock.calls.map(([url]) => url)
    expect(urls).toEqual(['https://x/geo/a.json', 'https://y/b.json'])
  })

  it('rejects an HTTP error with its status', async () => {
    vi.stubGlobal('fetch', async () => new Response('gone', { status: 404 }))
    await expect(loadAsset('a.json')).rejects.toMatchObject({ message: 'Could not load a.json', cause: new Error('404') })
  })

  it('rejects a non-JSON response with a readable error', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>'))
    await expect(loadAsset('a.json')).rejects.toMatchObject({ message: 'Could not load a.json', cause: new Error('not JSON') })
  })

  describe('binary assets', () => {
    const TILE = 'https://x/1.pbf'

    it('loads once, caches the bytes and forgets them when cleared', async () => {
      const fetchStub = vi.fn(async (_url: string) => new Response(new Uint8Array([1, 2, 3])))
      vi.stubGlobal('fetch', fetchStub)
      expect(peekBinaryAsset(TILE)).toEqual({ status: 'idle' })
      const pending = Promise.all([loadBinaryAsset(TILE), loadBinaryAsset(TILE)])
      expect(peekBinaryAsset(TILE)).toEqual({ status: 'loading' })
      const [a, b] = await pending
      expect(a).toBe(b)
      expect([...new Uint8Array(a)]).toEqual([1, 2, 3])
      expect(fetchStub).toHaveBeenCalledTimes(1)
      expect(peekBinaryAsset(TILE)).toEqual({ status: 'ready', value: a })
      clearAssets()
      expect(peekBinaryAsset(TILE)).toEqual({ status: 'idle' })
    })

    it('records an HTTP error', async () => {
      vi.stubGlobal('fetch', async () => new Response('', { status: 404 }))
      const error = 'Could not load https://x/1.pbf'
      await expect(loadBinaryAsset(TILE)).rejects.toThrow(error)
      expect(peekBinaryAsset(TILE)).toEqual({ status: 'error', error })
    })
  })

  it('keeps the other sources when one is configured', () => {
    configureMapSources({ tileJsonUrl: 'https://x/tiles.json' })
    expect(mapSources()).toEqual({ ...DEFAULT_SOURCES, tileJsonUrl: 'https://x/tiles.json' })
  })
})
