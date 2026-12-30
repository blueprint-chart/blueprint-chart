import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadBasemap } from '../charts/types/map/basemaps'
import { clearAssets, setAssetLoader } from '../charts/types/map/asset-store'
import { setReaderView } from '../charts/types/map/interaction'
import { stubTileServer } from '../charts/types/map/test-helpers'
import { updateSourceLine } from '../charts/frame/frame'
import { loadGeoAsset } from './backends/geo-loader'
import { renderBpc } from './render-bpc'

const WIDTH = 375
const LINE_H = 20
const TITLE_H = 24
const HEADER_PADDING = 24
const FRAMED_BORDER = 1
const FOOTER_PADDING = 32
const BUTTONS_H = 30
const CHARS_PER_LINE = 40
const LONG_SOURCE = 'A source that takes several lines. '.repeat(4)
const DATA = 'data { "France" = 82.5 "Japan" = 84.8 "Nigeria" = 53.9 }'
const CHARTS = {
  'map': `chart map { regions { } legend = false ${DATA}`,
  'map with a legend': `chart map { regions { } ${DATA}`,
  'column chart': `chart bar-vertical { ${DATA}`,
}
const NAMES = Object.keys(CHARTS) as (keyof typeof CHARTS)[]

describe('a chart of a fixed height', () => {
  let container: HTMLElement
  let frameHeight: number
  let charsPerLine: number
  let pageWidth: number
  let noteHeight: number
  let creditHeight: number

  const find = <T extends Element = HTMLElement>(selector: string) => container.querySelector<T>(selector)!

  function footerHeight(footer: HTMLElement): number {
    const text = footer.querySelector('.bc-frame-source')?.textContent ?? ''
    const lineCount = Math.ceil(text.length / charsPerLine)
    const buttons = footer.querySelector('.buttons') ? BUTTONS_H : 0
    const left = footer.querySelector<HTMLElement>('.bc-frame-footer-left')
    const leftMinHeight = parseFloat(left?.style.minHeight ?? '') || 0
    const leftHeight = Math.max(lineCount * LINE_H, leftMinHeight)
    const contentHeight = leftHeight + buttons + creditHeight
    const minHeight = parseFloat(footer.style.minHeight) || 0
    return FOOTER_PADDING + Math.max(contentHeight, minHeight)
  }

  function isShown(element: HTMLElement): boolean {
    return element.style.display !== 'none'
  }

  function layoutHeight(element: HTMLElement): number {
    if (element.matches('.bc-frame-footer')) {
      return footerHeight(element)
    }
    if (element.matches('.bc-frame-header')) {
      const title = element.querySelector<HTMLElement>('.bc-frame-title')
      const border = element.closest('.bc-theme-blueprint-framed') ? FRAMED_BORDER : 0
      return HEADER_PADDING + (title && isShown(title) ? TITLE_H : 0) + border
    }
    if (element.matches('.bc-frame-title')) {
      return isShown(element) ? TITLE_H : 0
    }
    if (element.matches('.bc-frame-note')) {
      return isShown(element) && element.textContent ? noteHeight : 0
    }
    return frameHeight
  }

  function draw(name: keyof typeof CHARTS, height: number, extra = ''): void {
    frameHeight = height
    renderBpc(container, `${CHARTS[name]} title = "A title" heightMode = "fixed" fixedHeight = ${height} ${extra} }`)
  }

  async function paint(): Promise<void> {
    for (let frame = 0; frame < 4; frame++) {
      await new Promise(resolve => requestAnimationFrame(resolve))
    }
  }

  /** Room between the bottom of the plot and what stands below it. Negative once they overlap. */
  function roomBelowPlot(): number {
    const plot = find('.bc-frame-body svg > g')
    const [, top] = plot.getAttribute('transform')!.match(/translate\([^,]+,\s*([^)]+)\)/)!
    const footerTop = frameHeight - layoutHeight(find('.bc-frame-footer')) - layoutHeight(find('.bc-frame-note'))
    return footerTop - Number(top) - plotHeight()
  }

  function plotHeight(): number {
    const clip = container.querySelector('.bc-map__plane')?.getAttribute('clip-path')
    if (clip) {
      return Number(find(`${clip.slice('url('.length, -1)} rect`).getAttribute('height'))
    }
    const bars = [...container.querySelectorAll('.bc-frame-body rect.bc-bar')]
    const bottoms = bars.map(bar => Number(bar.getAttribute('y')) + Number(bar.getAttribute('height')))
    return Math.max(...bottoms)
  }

  const reserved = () => Number(find('.bc-frame-body').dataset.footerH)
  const painted = () => layoutHeight(find('.bc-frame-footer')) + layoutHeight(find('.bc-frame-note'))

  beforeEach(async () => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
    await loadBasemap('world-countries')
    charsPerLine = CHARS_PER_LINE
    pageWidth = WIDTH
    noteHeight = LINE_H
    creditHeight = 0
    const style = document.createElement('style')
    style.textContent = `.bc-frame-title { line-height: ${TITLE_H}px }`
    container = document.createElement('div')
    document.body.replaceChildren(style, container)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return layoutHeight(this)
    })
    const computeStyle = globalThis.getComputedStyle
    vi.spyOn(globalThis, 'getComputedStyle').mockImplementation((element) => {
      const style = computeStyle(element)
      if (element.matches('.bc-frame-footer')) {
        const height = footerHeight(element as HTMLElement) - FOOTER_PADDING
        style.setProperty('height', `${height}px`)
      }
      if (element.matches('.bc-frame-footer-left')) {
        const height = footerHeight(element.parentElement!) - FOOTER_PADDING
        style.setProperty('height', `${height}px`)
      }
      return style
    })
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(() => frameHeight)
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, pageWidth, frameHeight))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  describe.each(NAMES)('%s', (name) => {
    it.each([
      ['longer', 'source = "S"', `source = "${LONG_SOURCE}" note = "A note"`],
      ['shorter', `source = "${LONG_SOURCE}" note = "A note"`, 'source = "S"'],
    ])('uses the height of its own footer when it is %s than the last one', async (_, before, after) => {
      draw(name, 480, before)
      await paint()
      draw(name, 480, after)
      expect(reserved()).toBe(painted())
      expect(roomBelowPlot()).toBeGreaterThanOrEqual(0)
    })

    it.each([270, 200])('stops above a long footer and keeps its title at %i px', (height) => {
      draw(name, height, `source = "${LONG_SOURCE}"`)
      expect(roomBelowPlot()).toBeGreaterThanOrEqual(0)
      expect(plotHeight()).toBeGreaterThan(0)
      expect(isShown(find('.bc-frame-title'))).toBe(true)
      expect(container.innerHTML).not.toMatch(/NaN|Infinity|(height|width)="-/)
    })

    it('makes room for the scene buttons, which arrive after the render', async () => {
      draw(name, 480, 'source = "S"')
      const addButtons = () => {
        const footer = find('.bc-frame-footer')
        if (!footer.querySelector('.buttons')) {
          footer.insertAdjacentHTML('beforeend', '<div class="buttons"></div>')
        }
      }
      addButtons()
      const observer = new MutationObserver(addButtons)
      observer.observe(container, { childList: true })
      await paint()
      observer.disconnect()
      expect(find('.buttons')).not.toBeNull()
      expect(reserved()).toBe(painted())
      expect(roomBelowPlot()).toBeGreaterThanOrEqual(0)
    })
  })

  it('follows a footer that wraps once the page is narrower', async () => {
    charsPerLine = 1000
    draw('map', 480, `source = "${LONG_SOURCE}"`)
    await paint()
    charsPerLine = CHARS_PER_LINE
    draw('map', 480, `source = "${LONG_SOURCE}"`)
    expect(reserved()).toBe(painted())
  })

  it('makes room for a credit that changes long after the render', async () => {
    draw('map', 480, 'source = "S"')
    await paint()
    const frame = find('.bc-frame')
    updateSourceLine(container, { source: 'S', mapCredit: LONG_SOURCE })
    await paint()
    expect(find('.bc-frame')).not.toBe(frame)
  })

  it('keeps room for the credit of the tiles, which comes and goes with the zoom', async () => {
    stubTileServer()
    frameHeight = 480
    renderBpc(container, 'chart map { tiles = "light" interactive = true heightMode = "fixed" fixedHeight = 480 }')
    await paint()
    const height = painted()
    const frame = find('.bc-frame')
    const credit = () => find('.bc-frame-source').textContent
    expect(credit()).toBe('Map: Natural Earth')
    setReaderView(container, { center: [2, 46], zoom: 5 })
    await paint()
    expect(credit()).toContain('OpenFreeMap')
    expect(painted()).toBe(height)
    expect(reserved()).toBe(height)
    expect(find('.bc-frame')).toBe(frame)
  })

  it('keeps no such room on a map that the reader cannot move', async () => {
    frameHeight = 480
    renderBpc(container, 'chart map { tiles = "light" heightMode = "fixed" fixedHeight = 480 }')
    await paint()
    expect(find('.bc-frame-source').textContent).toBe('Map: Natural Earth')
    expect(find('.bc-frame-footer').style.minHeight).toBe('')
  })

  it.each(['', 'interactive = true'])('keeps the room of the credit from a scene with tiles to one without (%s)', async (options) => {
    stubTileServer()
    frameHeight = 480
    const source = `chart map { tiles = "light" center = "2,46" zoom = 5 ${options} heightMode = "fixed" fixedHeight = 480 scene "Far" { zoom = 2 } }`
    const credit = () => find('.bc-frame-source').textContent
    renderBpc(container, source)
    await paint()
    const height = painted()
    expect(credit()).toContain('OpenFreeMap')
    renderBpc(container, source, { sceneIndex: 0 })
    await paint()
    expect(credit()).toBe('Map: Natural Earth')
    expect(painted()).toBe(height)
    expect(reserved()).toBe(height)
    expect(find('.bc-frame-footer-left').style.minHeight).not.toBe('')
  })

  it('draws again only once when the footer never settles', async () => {
    const drawn = new Set<Element>()
    const observer = new MutationObserver(() => {
      drawn.add(find('.bc-frame'))
      charsPerLine -= 5
    })
    observer.observe(container, { childList: true })
    draw('column chart', 480, `source = "${LONG_SOURCE}"`)
    await paint()
    observer.disconnect()
    expect(drawn.size).toBe(2)
  })

  describe('when it is short', () => {
    const TWO_LINES = 'A long source name that needs several lines in the footer'
    const FOUR_VALUES = 'data { "France" = 82.5 "Japan" = 84.8 "Nigeria" = 53.9 "Brazil" = 75.8 }'
    const CAP_HEIGHT = 8
    const TICK_LABEL_HEIGHT = 10
    const ARC_LABEL_ASCENT = 12
    const ARC_LABEL_DESCENT = 16
    const ARC_LABEL_HEIGHT = 23
    const ROUNDING = 0.001

    const findAll = (selector: string) => [...container.querySelectorAll(selector)]
    const headerBottom = () => layoutHeight(find('.bc-frame-header'))
    const footerTop = () => frameHeight - painted()

    /** Where the origin of an element is, plus its own y when it is a text. */
    function topOf(element: Element | null): number {
      if (!element || element.localName === 'svg') {
        return 0
      }
      const [, top = '0'] = element.getAttribute('transform')?.match(/translate\([^,]+,\s*([^)]+)\)/) ?? []
      const y = element.getAttribute('y') ?? '0'
      return Number(top) + Number(y) + topOf(element.parentElement)
    }

    function smallestGap(tops: number[]): number {
      const sorted = [...tops].sort((a, b) => a - b)
      const gaps = sorted.slice(1).map((top, index) => top - sorted[index])
      return Math.min(Infinity, ...gaps)
    }

    function drawShort(source: string, height: number): void {
      frameHeight = height
      renderBpc(container, source)
    }

    beforeEach(() => {
      creditHeight = LINE_H
    })

    describe('the legend of a map', () => {
      const legendTops = () => findAll('.bc-map__legend__item').map(topOf)
      const drawMap = (extra: string) => drawShort(`chart map {
        title = "A title" heightMode = "fixed" fixedHeight = 270 source = "${TWO_LINES}" ${extra}
        regions { } ${FOUR_VALUES} }`, 270)

      it('stays whole below the title', () => {
        drawMap('')
        const tops = legendTops()
        expect(new Set(tops).size).toBe(2)
        expect(Math.min(...tops)).toBeGreaterThanOrEqual(headerBottom())
      })

      it('is left out when a note takes its room', () => {
        noteHeight = 3 * LINE_H
        drawMap('note = "A note"')
        expect(legendTops()).toEqual([])
        expect(plotHeight()).toBe(footerTop() - headerBottom())
      })
    })

    describe.each([425, 375])('at %i px wide', (width) => {
      const drawChart = (type: string) => drawShort(`chart ${type} {
        title = "A title" heightMode = "fixed" fixedHeight = 200 source = "${TWO_LINES}" ${FOUR_VALUES} }`, 200)

      beforeEach(() => {
        pageWidth = width
      })

      it('keeps the names of a pie below the title and apart', () => {
        drawChart('pie')
        const labels = findAll('.bc-arc-direct-label')
        expect(labels.length).toBeGreaterThan(0)
        const tops = labels.map(topOf)
        expect(Math.min(...tops) - ARC_LABEL_ASCENT).toBeGreaterThanOrEqual(headerBottom() - ROUNDING)
        expect(Math.max(...tops) + ARC_LABEL_DESCENT).toBeLessThanOrEqual(footerTop() + ROUNDING)
        for (const anchor of ['start', 'end']) {
          const side = labels.filter(label => label.getAttribute('text-anchor') === anchor)
          expect(smallestGap(side.map(topOf))).toBeGreaterThanOrEqual(ARC_LABEL_HEIGHT)
        }
      })

      it.each(['line', 'bar-horizontal', 'bar-stacked', 'dot-plot'])('keeps the labels of a %s chart below the title and apart', (type) => {
        drawChart(type)
        const ticks = findAll('.bc-axis-vertical .tick').filter(tick => tick.querySelector('text'))
        const names = findAll('.bc-category-labels text')
        const tops = [...ticks, ...names].map(topOf)
        expect(tops.length).toBeGreaterThan(0)
        expect(Math.min(...tops) - TICK_LABEL_HEIGHT / 2).toBeGreaterThanOrEqual(headerBottom())
        expect(smallestGap(tops)).toBeGreaterThanOrEqual(TICK_LABEL_HEIGHT)
      })
    })

    it('keeps the value above the tallest bar below the line of the framed theme', async () => {
      drawShort(`chart bar-vertical {
        title = "Reported cases" theme = "blueprint-framed" heightMode = "fixed" fixedHeight = 320 source = "S"
        data { "A" = 10 "B" = 20 "C" = 15 } }`, 320)
      await paint()
      const tallest = findAll('.bc-value-label').find(label => label.textContent === '20')!
      expect(topOf(tallest) - CAP_HEIGHT).toBeGreaterThanOrEqual(headerBottom())
    })
  })
})
