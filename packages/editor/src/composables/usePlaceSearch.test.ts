import type { EffectScope } from 'vue'
import { usePlaceSearch } from './usePlaceSearch'

const PARIS = {
  geometry: { type: 'Point', coordinates: [2.3514992, 48.8566101] },
  properties: { name: 'Paris', state: 'Ile-de-France', country: 'France' },
}
const ADDRESS = {
  geometry: { type: 'Point', coordinates: [2.3, 48.8] },
  properties: { housenumber: '10', street: 'Rue de Rivoli', city: 'Paris', country: 'France' },
}

function answer(body: unknown, init: Partial<Response> = {}) {
  return { ok: true, json: () => Promise.resolve(body), ...init }
}

/** Never answers, but gives up when asked to, as the browser does. */
function hang(_url: string, { signal }: RequestInit) {
  return new Promise((_, reject) => {
    signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
  })
}

describe('usePlaceSearch', () => {
  const fetchMock = vi.fn()
  let scope: EffectScope

  function open() {
    return scope.run(() => usePlaceSearch())!
  }

  async function type(search: ReturnType<typeof usePlaceSearch>, text: string, waitMs = 300) {
    search.query.value = text
    await nextTick()
    await vi.advanceTimersByTimeAsync(waitMs)
  }

  beforeEach(() => {
    vi.useFakeTimers()
    fetchMock.mockReset().mockResolvedValue(answer({ features: [PARIS] }))
    vi.stubGlobal('fetch', fetchMock)
    scope = effectScope()
  })

  afterEach(() => {
    scope.stop()
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('debounces by 300 ms and cancels the previous request', async () => {
    const search = open()
    await type(search, 'Par', 100)
    await type(search, 'Pari', 100)
    await type(search, 'Paris', 299)
    expect(fetchMock).not.toHaveBeenCalled()
    fetchMock.mockImplementationOnce(hang)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const { signal } = fetchMock.mock.calls[0][1]
    expect(signal.aborted).toBe(false)

    await type(search, 'Paris 12', 0)
    expect(signal.aborted).toBe(true)
    expect(search.status.value).toBe('loading')
    await vi.advanceTimersByTimeAsync(300)
    expect(search.status.value).toBe('ready')
  })

  it('calls the service and maps features to label, detail and lonLat', async () => {
    fetchMock.mockResolvedValue(answer({ features: [PARIS, ADDRESS] }))
    const search = open()
    await type(search, ' São Paulo & co ')
    expect(fetchMock.mock.calls[0][0]).toBe('https://photon.komoot.io/api/?q=S%C3%A3o%20Paulo%20%26%20co&limit=6')
    expect(search.status.value).toBe('ready')
    expect(search.results.value).toEqual([
      { label: 'Paris', detail: 'Ile-de-France, France', lonLat: [2.3514992, 48.8566101] },
      { label: '10 Rue de Rivoli', detail: 'Paris, France', lonLat: [2.3, 48.8] },
    ])
  })

  it('asks for names in the languages of the author', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['fr-FR', 'fr', 'en'])
    const search = open()
    await type(search, 'Port of Beirut')
    expect(fetchMock.mock.calls[0][1].headers).toEqual({ 'Accept-Language': 'fr-FR,fr,en' })
  })

  it('needs at least 3 characters', async () => {
    const search = open()
    await type(search, 'Pa ')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(search.status.value).toBe('idle')
    await type(search, 'Paris')
    await type(search, 'P')
    expect(search.results.value).toEqual([])
    expect(search.status.value).toBe('idle')
  })

  it.each<[string, () => void]>([
    ['network error', () => fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))],
    ['HTTP 429', () => fetchMock.mockResolvedValue(answer({}, { ok: false, status: 429 }))],
    ['malformed JSON', () => fetchMock.mockResolvedValue(answer(null, { json: () => Promise.reject(new SyntaxError('Unexpected token')) }))],
    ['an unexpected answer', () => fetchMock.mockResolvedValue(answer({ message: 'hello' }))],
    ['a feature without a position', () => fetchMock.mockResolvedValue(answer({ features: [{ properties: { name: 'X' } }] }))],
  ])('%s ends in status "error" with no throw', async (_, fail) => {
    fail()
    const search = open()
    await type(search, 'Paris')
    expect(search.status.value).toBe('error')
    expect(search.results.value).toEqual([])
  })

  it('a timeout after 5 s ends in status "error"', async () => {
    fetchMock.mockImplementation(hang)
    const search = open()
    await type(search, 'Paris')
    await vi.advanceTimersByTimeAsync(4999)
    expect(search.status.value).toBe('loading')
    await vi.advanceTimersByTimeAsync(1)
    expect(search.status.value).toBe('error')
  })

  it('no result gives status "empty"', async () => {
    fetchMock.mockResolvedValue(answer({ features: [] }))
    const search = open()
    await type(search, 'Nowhere at all')
    expect(search.status.value).toBe('empty')
  })

  it('typing "48.85, 2.35" offers that coordinate without calling the service', async () => {
    const search = open()
    await type(search, '48.85, 2.35')
    expect(search.status.value).toBe('ready')
    expect(search.results.value).toEqual([
      { label: '48.85, 2.35', detail: 'Latitude 48.85, longitude 2.35', lonLat: [2.35, 48.85] },
    ])
    await type(search, '-33.9,151.2')
    expect(search.results.value[0].lonLat).toEqual([151.2, -33.9])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(['95, 200', '151.2, -33.9', '10, 181'])('"%s" is nowhere on Earth, and is not searched as an address', async (text) => {
    const search = open()
    await type(search, text)
    expect(search.status.value).toBe('invalid')
    expect(search.results.value).toEqual([])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('leaves out the places without any name', async () => {
    const nameless = { ...PARIS, properties: {} }
    fetchMock.mockResolvedValue(answer({ features: [nameless, PARIS] }))
    const search = open()
    await type(search, 'Paris')
    expect(search.results.value.map(({ label }) => label)).toEqual(['Paris'])
    fetchMock.mockResolvedValue(answer({ features: [nameless] }))
    await type(search, 'Paris 12')
    expect(search.status.value).toBe('empty')
  })

  it('stops the request when the search closes', async () => {
    fetchMock.mockImplementation(hang)
    const search = open()
    await type(search, 'Paris')
    scope.stop()
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true)
  })
})
