import { getReaderView, renderBpc, setReaderView } from '@blueprint-chart/lib'
import { exportFramePng, exportFrameSvg, exportPng, exportSvg, buildFrameSvgFromDom } from '@/utils/export/image'
import { useImageExport } from './useImageExport'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('an interactive map', () => {
  const OUTLINE = [[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]
  const REGION = { type: 'Polygon', arcs: [[0]], properties: { id: 'A', name: 'A' } }
  const TOPOLOGY = { type: 'Topology', objects: { regions: { type: 'GeometryCollection', geometries: [REGION] } }, arcs: [OUTLINE] }
  const GEOMETRY = JSON.stringify(JSON.stringify(TOPOLOGY))
  const MAP = `chart map {\n basemap = "geometry:shape"\n interactive = true\n geometry "shape" { topojson = ${GEOMETRY} }\n data {\n "A" = 1\n }\n}`

  it('is exported as authored, without its controls, and stays where the reader moved it', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    renderBpc(container, MAP)
    const outline = () => container.querySelector('.bc-map__region')!.getAttribute('d')!
    const authored = outline()
    setReaderView(container, { center: [0.2, 0.2], zoom: 11 })
    await new Promise(resolve => requestAnimationFrame(resolve))
    expect(outline()).not.toBe(authored)
    const view = getReaderView(container)
    const createObjectURL = vi.fn((_: Blob) => 'blob:mock-url')
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL: vi.fn() })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    const { downloadSvg } = useImageExport(shallowRef(container))
    downloadSvg()

    const [blob] = createObjectURL.mock.calls[0]
    const reader = new FileReader()
    reader.readAsText(blob)
    await new Promise(resolve => reader.addEventListener('load', resolve))
    const markup = String(reader.result)
    expect(markup).toContain(authored)
    expect(markup).not.toContain('bc-map__controls')
    expect(markup).not.toContain('tabindex')
    expect(getReaderView(container)).toEqual(view)
    vi.unstubAllGlobals()
    container.remove()
  })

  it('is exported without its button when its basemap failed to load', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')))
    const container = document.createElement('div')
    document.body.appendChild(container)
    renderBpc(container, 'chart map { basemap = "continents" }')
    await vi.waitFor(() => expect(container.querySelector('[aria-label="Try again"]')).not.toBeNull())

    const { markup } = buildFrameSvgFromDom(container.querySelector('.bc-frame')!)!

    expect(markup).toContain('Could not load the map')
    expect(markup).not.toContain('Try again')
    vi.unstubAllGlobals()
    container.remove()
  })

  it('is exported without the advice to reload the page when its tiles are out of reach', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')))
    const container = document.createElement('div')
    document.body.appendChild(container)
    renderBpc(container, 'chart map { basemap = "none" tiles = "light" center = "2.35,48.88" zoom = 14 }')
    await vi.waitFor(() => expect(container.textContent).toContain('Reload the page'))

    const { markup } = buildFrameSvgFromDom(container.querySelector('.bc-frame')!)!

    expect(markup).toContain('Detailed basemap unavailable')
    expect(markup).not.toContain('Reload the page')
    vi.unstubAllGlobals()
    container.remove()
  })
})

describe('a map with marks to explore', () => {
  const OUTLINE = [[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]
  const REGION = { type: 'Polygon', arcs: [[0]], properties: { id: 'A', name: 'A' } }
  const TOPOLOGY = { type: 'Topology', objects: { regions: { type: 'GeometryCollection', geometries: [REGION] } }, arcs: [OUTLINE] }
  const GEOMETRY = JSON.stringify(JSON.stringify(TOPOLOGY))
  const MAP = `chart map {\n title = "Rates"\n basemap = "geometry:shape"\n geometry "shape" { topojson = ${GEOMETRY} }\n data { series = "Rate" "A" = 1 }\n regions { value = "Rate" }\n marker "Here" { at = "0.5,0.5" }\n}`

  it('is exported as a single image with its title and description', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    renderBpc(container, MAP)
    const live = container.innerHTML
    for (const mark of ['region', 'marker', 'legend__item']) {
      expect(container.querySelector(`.bc-map__${mark}[tabindex]`)).not.toBeNull()
    }

    const { markup } = buildFrameSvgFromDom(container)!
    const exported = new DOMParser().parseFromString(markup, 'image/svg+xml')
    const root = exported.documentElement
    const plot = root.querySelector('svg.bc-map')!

    expect(exported.querySelectorAll('[tabindex]')).toHaveLength(0)
    expect(plot.getAttribute('role')).toBe('img')
    expect(plot.querySelectorAll('[role], [aria-label]')).toHaveLength(0)
    expect(plot.hasAttribute('aria-describedby')).toBe(false)
    for (const image of [root, plot]) {
      expect(image.getAttribute('aria-label')).toBe('Rates')
      expect(image.querySelector(':scope > title')?.textContent).toBe('Rates')
      expect(image.querySelector(':scope > desc')?.textContent).toContain('1 marker: Here.')
    }
    expect(container.innerHTML).toBe(live)
    container.remove()
  })
})

describe('exportSvg', () => {
  it('serializes the SVG and triggers a download', () => {
    const revokeObjectURL = vi.fn()
    const createObjectURL = vi.fn(() => 'blob:mock-url')
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })

    const clickSpy = vi.fn()
    vi.spyOn(document, 'createElement').mockReturnValue({
      set href(_v: string) { /* noop */ },
      set download(_v: string) { /* noop */ },
      click: clickSpy,
    } as unknown as HTMLAnchorElement)

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('width', '100')

    exportSvg(svg, 'test.svg')

    expect(createObjectURL).toHaveBeenCalledOnce()
    const blob = (createObjectURL.mock.calls[0] as unknown as [Blob])[0]
    expect(blob.type).toBe('image/svg+xml;charset=utf-8')
    expect(clickSpy).toHaveBeenCalledOnce()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-url')
  })
})

describe('characters that XML forbids', () => {
  const CHART = `chart bar-vertical {
  title = "No\\u001f overlay 🎉"
  overlay "Lo\\u001fw" { color = "#e15759" }
  data {
    series = "V","Lo\\u001fw"
    "a" = 10,8
    "b" = 20,18
  }
}`

  let container: HTMLElement
  let createObjectURL: ReturnType<typeof vi.fn<(blob: Blob) => string>>

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    renderBpc(container, CHART)
    createObjectURL = vi.fn((_: Blob) => 'blob:mock-url')
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL: vi.fn() })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    container.remove()
  })

  async function readPicture(): Promise<Document> {
    const [blob] = createObjectURL.mock.calls[0]
    const reader = new FileReader()
    reader.readAsText(blob)
    await new Promise(resolve => reader.addEventListener('load', resolve))
    return new DOMParser().parseFromString(String(reader.result), 'image/svg+xml')
  }

  const copies = {
    'an SVG of the frame': () => exportFrameSvg(container),
    'an SVG of the plot': () => exportSvg(container.querySelector('svg')!),
    'a PNG of the frame': () => void exportFramePng(container),
    'a PNG of the plot': () => void exportPng(container.querySelector('svg')!, 100, 100),
  }

  it.each(Object.entries(copies))('are left out of %s', async (_, copyChart) => {
    copyChart()
    const picture = await readPicture()
    expect(picture.querySelector('parsererror')).toBeNull()
    expect(picture.querySelector('title')!.textContent).toBe('No overlay 🎉')
    expect(picture.documentElement.textContent).toContain('Low')
  })
})

describe('useImageExport', () => {
  it('returns downloadSvg and downloadPng functions', () => {
    const containerRef = shallowRef(null)
    const { downloadSvg, downloadPng } = useImageExport(containerRef)
    expect(typeof downloadSvg).toBe('function')
    expect(typeof downloadPng).toBe('function')
  })

  it('downloadSvg does nothing when container is null', () => {
    const containerRef = shallowRef(null)
    const { downloadSvg } = useImageExport(containerRef)
    expect(() => downloadSvg()).not.toThrow()
  })

  it('downloadSvg does nothing when no SVG is found', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const containerRef = shallowRef(container)
    const { downloadSvg } = useImageExport(containerRef)
    expect(() => downloadSvg()).not.toThrow()
    container.remove()
  })
})

describe('buildFrameSvgFromDom (#69)', () => {
  const LINE_LENGTH = 14
  const LINE_HEIGHT = 20
  const TEXT_LEFT = 16

  /** jsdom has no layout: every line gets the same number of characters. */
  beforeEach(() => {
    Range.prototype.getClientRects = function (this: Range) {
      const line = Math.floor(this.startOffset / LINE_LENGTH)
      const column = this.startOffset % LINE_LENGTH
      const rect = new DOMRect(TEXT_LEFT + column, line * LINE_HEIGHT, 1, LINE_HEIGHT)
      return [rect] as unknown as DOMRectList
    }
  })

  afterEach(() => {
    Reflect.deleteProperty(Range.prototype, 'getClientRects')
  })

  function buildFrame(): HTMLElement {
    const frame = document.createElement('div')
    frame.className = 'bc-frame'
    const title = document.createElement('h3')
    title.className = 'bc-frame-title'
    title.textContent = 'Headline here'
    frame.appendChild(title)
    const body = document.createElement('div')
    body.className = 'bc-frame-body'
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('role', 'img')
    svg.setAttribute('aria-label', 'Headline here')
    const desc = document.createElementNS('http://www.w3.org/2000/svg', 'desc')
    desc.textContent = 'bar vertical chart of 2 categories.'
    svg.appendChild(desc)
    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
    rect.setAttribute('class', 'bc-bar')
    svg.appendChild(rect)
    body.appendChild(svg)
    frame.appendChild(body)
    document.body.appendChild(frame)
    return frame
  }

  it('builds a pure-SVG frame with no foreignObject, so the canvas is never tainted', () => {
    const frame = buildFrame()
    const built = buildFrameSvgFromDom(frame)
    frame.remove()

    expect(built).not.toBeNull()
    expect(built!.markup).not.toContain('foreignObject')
    expect(built!.markup).toContain('Headline here')
    expect(built!.markup).toContain('class="bc-bar"')
  })

  it('keeps the colors that the theme of the page gives to a map', () => {
    const frame = buildFrame()
    const svg = frame.querySelector('svg')!
    svg.style.setProperty('--bc-map-border', '#1c1c1c')
    const mark = frame.querySelector('.bc-bar')!
    mark.setAttribute('stroke', 'var(--bc-map-border, #fff)')
    mark.setAttribute('fill', 'var(--bc-map-land, #e9e9e6)')
    const built = buildFrameSvgFromDom(frame)
    frame.remove()

    expect(built!.markup).toContain('stroke="#1c1c1c"')
    expect(built!.markup).toContain('fill="var(--bc-map-land, #e9e9e6)"')
  })

  it('draws the names under the axis in the text color of a dark canvas in a light page', () => {
    const frame = buildFrame()
    const card = document.createElement('div')
    card.style.color = 'rgb(33, 37, 41)'
    frame.replaceWith(card)
    card.appendChild(frame)
    frame.style.color = 'rgb(170, 170, 170)'
    const { markup } = buildFrameSvgFromDom(card)!
    card.remove()

    expect(markup).toMatch(/^<svg[^>]* color="rgb\(170, 170, 170\)"/)
  })

  it('draws the texts over a plot that fills a frame of fixed height', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 200))
    const frame = buildFrame()
    const svg = frame.querySelector('svg')!
    svg.style.width = '100%'
    svg.style.height = '100%'
    const { markup } = buildFrameSvgFromDom(frame)!
    frame.remove()

    expect(markup.indexOf('>Headline here</text>')).toBeGreaterThan(markup.indexOf('class="bc-bar"'))
    expect(markup).not.toContain('100%;')
  })

  it('breaks a long title where the page does, inside its padding', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 40))
    const frame = buildFrame()
    frame.querySelector('.bc-frame-title')!.textContent = 'Two of the six strongest'
    const built = buildFrameSvgFromDom(frame)
    frame.remove()

    expect(built!.markup).toMatch(/<text x="16"[^>]*>Two of the six<\/text>/)
    expect(built!.markup).toMatch(/<text x="17"[^>]*>strongest<\/text>/)
  })

  it('starts the credit at its edge, in place of the logo that is left out', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(4, 0, 300, 20))
    const frame = buildFrame()
    const credit = document.createElement('a')
    credit.className = 'bc-frame-credit'
    credit.textContent = 'Our credit'
    frame.appendChild(credit)
    const built = buildFrameSvgFromDom(frame)
    frame.remove()

    expect(built!.markup).toMatch(/<text x="0"[^>]*>Our credit<\/text>/)
  })

  it('ends a clamped title with an ellipsis and leaves its hidden lines out', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, LINE_HEIGHT))
    const frame = buildFrame()
    frame.querySelector('.bc-frame-title')!.textContent = 'Two of the six strongest'
    const built = buildFrameSvgFromDom(frame)
    frame.remove()

    expect(built!.markup).toContain('>Two of the six…</text>')
    expect(built!.markup).not.toContain('strongest')
  })

  it('numbers the annotations listed below a narrow map', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 20))
    const frame = buildFrame()
    const list = document.createElement('ol')
    list.className = 'bc-frame-note bc-map__annotation-list'
    list.innerHTML = '<li>Highest rate</li><li>Lowest rate</li>'
    frame.appendChild(list)
    const built = buildFrameSvgFromDom(frame)
    frame.remove()

    expect(built!.markup).toContain('>1. Highest rate</text>')
    expect(built!.markup).toContain('>2. Lowest rate</text>')
    expect(built!.markup).not.toContain('Highest rateLowest rate')
  })

  it('carries the chart accessibility metadata onto the exported root', () => {
    const frame = buildFrame()
    const built = buildFrameSvgFromDom(frame)
    frame.remove()

    expect(built!.markup).toMatch(/^<svg[^>]*role="img"/)
    expect(built!.markup).toMatch(/^<svg[^>]*aria-label="Headline here"/)
    expect(built!.markup).toContain('<desc>bar vertical chart of 2 categories.</desc>')
  })
})

describe('downloadPng error surfacing (#69)', () => {
  it('reports a failed export instead of silently doing nothing', async () => {
    const container = document.createElement('div')
    const frame = document.createElement('div')
    frame.className = 'bc-frame'
    frame.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'))
    container.appendChild(frame)
    document.body.appendChild(container)
    vi.stubGlobal('URL', {
      createObjectURL: () => { throw new Error('object URL unavailable') },
      revokeObjectURL: vi.fn(),
    })

    const { downloadPng, error } = useImageExport(shallowRef(container))
    await downloadPng()

    expect(error.value).toBe('Couldn\'t create the PNG. Try a smaller scale, or download SVG instead.')
    container.remove()
  })

  it('logs the original error to the console', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const failure = new Error('Could not create PNG blob')
    const container = document.createElement('div')
    const frame = document.createElement('div')
    frame.className = 'bc-frame'
    frame.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'))
    container.appendChild(frame)
    document.body.appendChild(container)
    vi.stubGlobal('URL', {
      createObjectURL: () => { throw failure },
      revokeObjectURL: vi.fn(),
    })

    const { downloadPng } = useImageExport(shallowRef(container))
    await downloadPng()

    expect(consoleError).toHaveBeenCalledWith(failure)
    container.remove()
  })

  it('asks for data or another scene when the SVG download has no chart', () => {
    const container = document.createElement('div')
    const frame = document.createElement('div')
    frame.className = 'bc-frame'
    container.appendChild(frame)

    const { downloadSvg, error } = useImageExport(shallowRef(container))
    downloadSvg()

    expect(error.value).toBe('There\'s no chart to export here. Add data, or pick a scene that has a chart.')
  })

  it('asks for data or another scene when there is no chart', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)

    const { downloadPng, error } = useImageExport(shallowRef(container))
    await downloadPng()

    expect(error.value).toBe('There\'s no chart to export here. Add data, or pick a scene that has a chart.')
    container.remove()
  })
})
