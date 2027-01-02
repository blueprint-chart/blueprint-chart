import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import type { ChartData, ChartOptions } from '../../types'
import { clearAssets, setAssetLoader } from './asset-store'
import { MAP_RETRY_EVENT } from './failure'
import { render, retryMap } from './map'
import { settleMap } from './test-helpers'

const NO_DATA: ChartData = { labels: [], values: [] }
const ALPS: ChartOptions = { basemap: 'none', center: '7.03,45.09', zoom: '11', projection: 'mercator' }
const LONG_ENOUGH_MS = 60_000
const WORLD: ChartOptions = { basemap: 'world-countries' }
const TILES_NOTICE = 'Detailed basemap unavailable'

describe('map outages', () => {
  let container: HTMLElement

  const notice = () => container.querySelector('.bc-map__notice')?.textContent ?? ''

  const france = () => container.querySelector('path[data-region-id="FRA"]')
  const button = () => container.querySelector<SVGGElement>('[role="button"][aria-label="Try again"]')

  function failWith(cause: Error): void {
    setAssetLoader(() => Promise.reject(cause))
  }

  async function draw(options: ChartOptions): Promise<void> {
    render(container, NO_DATA, options)
    await settleMap(container)
  }

  beforeEach(() => {
    clearAssets()
    setAssetLoader(null)
    container = document.createElement('div')
    container.dataset.bcContentWidth = '640'
    container.dataset.bcContentHeight = '400'
    document.body.replaceChildren(container)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    setAssetLoader(loadGeoAsset)
  })

  describe('a service that never answers', () => {
    function stubHangingServer(answered: Record<string, unknown> = {}): void {
      vi.stubGlobal('fetch', (url: string, { signal }: RequestInit = {}) => new Promise((resolve, reject) => {
        if (url in answered) {
          resolve(Response.json(answered[url]))
        }
        signal?.addEventListener('abort', () => reject(signal.reason))
      }))
    }

    it.each<[string, ChartOptions, string]>([
      ['core file', { basemap: 'world-countries' }, 'Could not load'],
      ['hosted boundaries', { basemap: 'gb:FRA-ADM1' }, 'Could not load'],
      ['tile source', { ...ALPS, tiles: 'light' }, 'Detailed basemap unavailable'],
      ['tiles', { ...ALPS, tiles: 'light' }, 'Some map tiles could not be loaded'],
      ['relief', { ...ALPS, relief: true }, 'Some relief tiles could not be loaded'],
    ])('gives the notice of an outage after a while: %s', async (name, options, message) => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const tileJson = { 'https://tiles.openfreemap.org/planet': { tiles: ['https://tiles.test/{z}/{x}/{y}.pbf'] } }
      stubHangingServer(name === 'tiles' ? tileJson : {})
      render(container, NO_DATA, options)
      await vi.advanceTimersByTimeAsync(5000)
      expect(notice()).not.toContain(message)
      await vi.advanceTimersByTimeAsync(LONG_ENOUGH_MS)
      expect(notice()).toContain(message)
    })

    /** An abort breaks the body of the answer, as in a browser. */
    function stubDownload(send: (body: ReadableStreamDefaultController<Uint8Array>) => void): void {
      vi.stubGlobal('fetch', async (_url: string, { signal }: RequestInit = {}) => {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            signal?.addEventListener('abort', () => controller.error(signal.reason))
            send(controller)
          },
        })
        return new Response(body)
      })
    }

    it('gives the notice of an outage when a download stalls', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const start = new TextEncoder().encode('{')
      stubDownload(body => body.enqueue(start))
      render(container, NO_DATA, WORLD)
      await vi.advanceTimersByTimeAsync(5000)
      expect(notice()).toBe('Loading map…')
      await vi.advanceTimersByTimeAsync(LONG_ENOUGH_MS)
      expect(notice()).toBe('Could not load the map "World countries"')
    })

    it('waits for a slow download for as long as it goes on', async () => {
      const file = JSON.stringify(await loadGeoAsset('world-countries.json'))
      const bytes = new TextEncoder().encode(file)
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      stubDownload((body) => {
        setTimeout(() => body.enqueue(bytes.slice(0, 1000)), 15_000)
        setTimeout(() => {
          body.enqueue(bytes.slice(1000))
          body.close()
        }, 30_000)
      })
      render(container, NO_DATA, WORLD)
      await vi.advanceTimersByTimeAsync(LONG_ENOUGH_MS)
      expect(france()).not.toBeNull()
      expect(vi.getTimerCount()).toBe(0)
    })

    it('leaves no timer behind once the service has answered', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      vi.stubGlobal('fetch', async () => Response.json(await loadGeoAsset('world-countries.json')))
      render(container, NO_DATA, { basemap: 'world-countries' })
      await settleMap(container)
      expect(container.querySelector('path[data-region-id="FRA"]')).not.toBeNull()
      expect(vi.getTimerCount()).toBe(0)
    })
  })

  describe('a basemap that fails to load', () => {
    it.each(['Failed to fetch', '404'])('is named as in the basemap picker, without "%s"', async (reason) => {
      failWith(new Error(reason))
      await draw(WORLD)
      expect(notice()).toBe('Could not load the map "World countries"')
    })

    it('is named from the catalog when it is hosted online', async () => {
      setAssetLoader(path => path === 'catalog.json' ? loadGeoAsset(path) : Promise.reject(new Error('503')))
      await draw({ basemap: 'gb:FRA-ADM1' })
      expect(notice()).toBe('Could not load the map "France, level 1 (ADM1)"')
    })

    it('is named by its code when the catalog is out of reach too', async () => {
      failWith(new Error('503'))
      await draw({ basemap: 'gb:FRA-ADM1' })
      expect(notice()).toBe('Could not load the map "FRA ADM1"')
    })

    it('says so in the middle of the empty map, above the button', async () => {
      failWith(new Error('404'))
      await draw({ ...WORLD, frame: null, interactive: true })
      const text = container.querySelector('.bc-map__notice')!
      const [, x, y] = /translate\((.+),(.+)\)/.exec(button()!.getAttribute('transform')!)!.map(Number)
      const width = Number(button()!.querySelector('rect')!.getAttribute('width'))
      const height = Number(button()!.querySelector('rect')!.getAttribute('height'))
      const top = Number(text.getAttribute('y')) - 11
      expect(text.getAttribute('text-anchor')).toBe('middle')
      expect(text.querySelector('tspan')!.getAttribute('x')).toBe('320')
      expect(x + width / 2).toBeCloseTo(320)
      expect(y).toBeGreaterThan(top + 11)
      expect((top + y + height) / 2).toBeCloseTo(200, -1)
    })

    it.each<[string, () => void]>([
      ['a click', () => button()!.dispatchEvent(new MouseEvent('click', { bubbles: true }))],
      ['Enter', () => button()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))],
      ['retryMap', () => retryMap(container)],
    ])('is asked for again with %s, and drawn when it answers', async (_, retry) => {
      failWith(new Error('offline'))
      await draw(WORLD)
      expect(france()).toBeNull()
      const onRetry = vi.fn()
      document.addEventListener(MAP_RETRY_EVENT, onRetry, { once: true })
      setAssetLoader(loadGeoAsset)
      retry()
      expect(onRetry).toHaveBeenCalledOnce()
      expect(notice()).toBe('Loading map…')
      await settleMap(container)
      expect(france()).not.toBeNull()
      expect(notice()).toBe('')
      expect(button()).toBeNull()
    })

    it('can be tried again after a file that is no basemap', async () => {
      setAssetLoader(async () => ({}))
      await draw(WORLD)
      setAssetLoader(loadGeoAsset)
      retryMap(container)
      await settleMap(container)
      expect(france()).not.toBeNull()
    })

    it('can fail again', async () => {
      const loader = vi.fn(() => Promise.reject(new Error('offline')))
      setAssetLoader(loader)
      await draw(WORLD)
      retryMap(container)
      await settleMap(container)
      expect(loader).toHaveBeenCalledTimes(2)
      expect(button()).not.toBeNull()
    })

    it('keeps the focus on the map after a retry with the keyboard', async () => {
      failWith(new Error('offline'))
      await draw(WORLD)
      button()!.focus()
      retryMap(container)
      expect(document.activeElement).toBe(container.querySelector('svg.bc-map'))
    })

    it.each<[string, ChartOptions, boolean]>([
      ['an export', WORLD, true],
      ['a thumbnail', { ...WORLD, frame: null }, false],
    ])('has no button in %s', async (_, options, isStatic) => {
      container.toggleAttribute('data-bc-static', isStatic)
      failWith(new Error('offline'))
      await draw(options)
      expect(notice()).toContain('World countries')
      expect(container.querySelector('[role="button"]')).toBeNull()
    })

    it('is unknown, without a button, when the catalog does not list it', async () => {
      setAssetLoader(path => path === 'catalog.json' ? loadGeoAsset(path) : Promise.reject(new Error('404')))
      await draw({ basemap: 'gb:XXX-ADM1' })
      expect(notice()).toBe('Unknown basemap "gb:XXX-ADM1"')
      expect(button()).toBeNull()
    })

    it('has no button when the basemap does not exist', async () => {
      await draw({ basemap: 'nope' })
      expect(button()).toBeNull()
    })
  })

  describe('background tiles out of reach', () => {
    const TILED: ChartOptions = { ...ALPS, tiles: 'light' }

    it('say what to do next', async () => {
      failWith(new Error('offline'))
      await draw(TILED)
      const lines = [...container.querySelectorAll('.bc-map__notice tspan')].map(line => line.textContent)
      expect(lines).toEqual([TILES_NOTICE, 'Reload the page to try again'])
    })

    it('have nothing to reload in an export', async () => {
      container.dataset.bcStatic = ''
      failWith(new Error('offline'))
      await draw(TILED)
      expect(notice()).toBe(TILES_NOTICE)
    })
  })
})
