import { flushPromises } from '@vue/test-utils'
import { ChartType, settleAssets } from '@blueprint-chart/lib'
import { snapshotFromState } from '@/utils/chart/chartRender'
import { parseChartState } from '@/utils/chart/chartState'
import { renderSceneThumbnails, renderThumbnailSvg } from './useChartThumbnail'

const { mockRenderChart } = vi.hoisted(() => ({ mockRenderChart: vi.fn() }))

vi.mock('@blueprint-chart/lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@blueprint-chart/lib')>()
  return { ...actual, renderChart: mockRenderChart, settleAssets: vi.fn(async () => false) }
})

const DATA = { labels: ['A'], values: [1] }

function themeAtRender(allowDarkMode: boolean | undefined, theme: 'light' | 'dark') {
  let seen: string | null = null
  mockRenderChart.mockImplementationOnce((container: HTMLElement) => {
    seen = container.getAttribute('data-bs-theme')
    container.innerHTML = '<svg></svg>'
  })
  renderThumbnailSvg({ chartType: ChartType.BarVertical, data: DATA, options: { allowDarkMode } }, theme)
  return seen
}

describe('renderThumbnailSvg', () => {
  it('renders with the given theme', () => {
    expect(themeAtRender(true, 'dark')).toBe('dark')
    expect(themeAtRender(true, 'light')).toBe('light')
  })

  it('renders light when dark mode is not allowed', () => {
    expect(themeAtRender(false, 'dark')).toBe('light')
  })

  it('allows dark mode when the option is unset', () => {
    expect(themeAtRender(undefined, 'dark')).toBe('dark')
  })

  it('paints the themed card surface before rendering the frameless chart', () => {
    let surface = ''
    mockRenderChart.mockImplementationOnce((container: HTMLElement) => {
      surface = container.style.backgroundColor
      container.innerHTML = '<svg></svg>'
    })
    renderThumbnailSvg({ chartType: ChartType.BarVertical, data: DATA }, 'dark')
    expect(surface).toBe('var(--bs-card-bg)')
  })

  it('bakes the container background the labels were tuned against', () => {
    mockRenderChart.mockImplementationOnce((container: HTMLElement) => {
      container.style.backgroundColor = 'rgb(1, 2, 3)'
      container.innerHTML = '<svg></svg>'
    })
    const svg = renderThumbnailSvg({ chartType: ChartType.BarVertical, data: DATA }, 'dark')
    expect(svg).toContain('background: rgb(1, 2, 3)')
  })

  function tiledMapThumbnail(legend: string) {
    mockRenderChart.mockImplementationOnce((container: HTMLElement) => {
      container.style.backgroundColor = 'rgb(1, 2, 3)'
      container.innerHTML = `<svg>
        <g class="bc-map__tiles"><rect fill="rgb(4, 5, 6)"></rect></g>
        <g class="bc-map__legend">${legend}</g>
      </svg>`
    })
    return renderThumbnailSvg({ chartType: ChartType.Map, data: DATA }, 'light')
  }

  it('extends the ground of a tiled map up to the edges', () => {
    expect(tiledMapThumbnail('')).toContain('background: rgb(4, 5, 6)')
  })

  it('keeps the card surface behind the legend of a tiled map', () => {
    expect(tiledMapThumbnail('<text>Legend</text>')).toContain('background: rgb(1, 2, 3)')
  })
})

describe('renderSceneThumbnails', () => {
  it('keeps the bar column and overlays on the base and scene thumbnails', () => {
    const state = parseChartState(`chart bar-vertical {
  overlay "Low" "High" {
    pattern = stripes
    repeat = true
  }
  data {
    series = "Value","Low","High"
    "A" = 2,1,3
  }
  scene "First" {
    title = "First"
  }
}`)
    mockRenderChart.mockClear()
    mockRenderChart.mockImplementation((container: HTMLElement) => {
      container.innerHTML = '<svg></svg>'
    })
    renderSceneThumbnails(snapshotFromState(state), 'light')
    const definitions = mockRenderChart.mock.calls.map(call => call[1])
    const seriesNames = definitions.map(d => d.data.series?.map((s: { name: string }) => s.name))
    const overlayColumns = definitions.map(d => d.overlays?.map((o: { columns: string[] }) => o.columns))
    expect(seriesNames).toEqual([['Value', 'Low', 'High'], ['Value', 'Low', 'High']])
    expect(overlayColumns).toEqual([[['Low', 'High']], [['Low', 'High']]])
  })

  it('draws a picture, which has nothing to interact with', () => {
    const snapshot = snapshotFromState(parseChartState('chart bar-vertical {\n  data {\n    "A" = 1\n  }\n}'))
    mockRenderChart.mockClear()
    renderSceneThumbnails(snapshot, 'light')
    const [container] = mockRenderChart.mock.calls[0]
    expect(container.dataset.bcStatic).toBeDefined()
  })

  it('tells when the assets missing from a thumbnail have arrived', async () => {
    const snapshot = snapshotFromState(parseChartState('chart bar-vertical {\n  data {\n    "A" = 1\n  }\n}'))
    const onAssets = vi.fn()
    renderSceneThumbnails(snapshot, 'light', onAssets)
    await flushPromises()
    expect(onAssets).not.toHaveBeenCalled()

    vi.mocked(settleAssets).mockResolvedValueOnce(true)
    renderSceneThumbnails(snapshot, 'light', onAssets)
    await flushPromises()
    expect(onAssets).toHaveBeenCalledTimes(1)
  })
})
