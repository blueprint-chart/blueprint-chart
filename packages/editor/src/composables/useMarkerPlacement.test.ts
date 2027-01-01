import type { EffectScope } from 'vue'
import { ChartType } from '@blueprint-chart/lib'
import { useChartConfig } from '@/stores/chartConfig'
import { drawMarkers, point } from '@/utils/map/testPreview'
import { openMap } from '@/utils/map/testMap'
import { useMarkerPlacement } from './useMarkerPlacement'

vi.mock('@blueprint-chart/lib', async (importOriginal) => {
  const lib = await importOriginal<typeof import('@blueprint-chart/lib')>()
  const { lonLatOfPixel } = await import('@/utils/map/testPreview')
  return { ...lib, mapLonLatAt: lonLatOfPixel }
})

describe('useMarkerPlacement', () => {
  let scope: EffectScope
  let container: HTMLElement
  let map: ReturnType<typeof openMap>

  const markers = () => map.layers.value.filter(({ kind }) => kind === 'marker')

  function open() {
    return scope.run(() => useMarkerPlacement(ref(container)))!
  }

  beforeEach(() => {
    map = openMap()
    container = drawMarkers([])
    scope = effectScope()
  })

  afterEach(() => scope.stop())

  it('"Place on map" then a click on the preview adds a marker there and selects it', () => {
    const { placing, startPlacing } = open()
    const svg = container.querySelector('svg')!
    point(svg, 'click', 20, 480)
    expect(markers()).toEqual([])

    startPlacing()
    point(svg, 'click', 20, 480)
    expect(markers()).toEqual([{ kind: 'marker', target: 'Marker', props: { at: '2,48' } }])
    expect(map.pickedIndex.value).toBe(map.layers.value.length - 1)
    expect(placing.value).toBe(false)

    startPlacing()
    point(svg, 'click', 30, 480)
    expect(markers().map(({ target }) => target)).toEqual(['Marker', 'Marker 2'])
  })

  it('Escape cancels, and is not seen by the rest of the page', () => {
    const { placing, startPlacing } = open()
    const onKeydown = vi.fn()
    window.addEventListener('keydown', onKeydown)
    const press = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    startPlacing()
    press()
    expect(placing.value).toBe(false)
    expect(onKeydown).not.toHaveBeenCalled()
    press()
    expect(onKeydown).toHaveBeenCalledTimes(1)
    window.removeEventListener('keydown', onKeydown)
    point(container.querySelector('svg')!, 'click', 20, 480)
    expect(markers()).toEqual([])
  })

  it('keeps waiting after a click on the zoom buttons or out of the map', () => {
    const { placing, startPlacing } = open()
    startPlacing()
    point(container.querySelector('[role="button"]')!, 'click', 20, 480)
    point(container.querySelector('svg')!, 'click', -5, 480)
    expect(markers()).toEqual([])
    expect(placing.value).toBe(true)
  })

  describe('with the keyboard', () => {
    let opener: HTMLButtonElement

    const svg = () => container.querySelector<SVGSVGElement>('svg')!

    function press(key: string, init: KeyboardEventInit = {}) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
      document.activeElement!.dispatchEvent(event)
    }

    async function start() {
      const placement = open()
      opener.focus()
      placement.startPlacing()
      await nextTick()
      return placement
    }

    beforeEach(() => {
      opener = document.createElement('button')
      document.body.append(opener)
      svg().setAttribute('tabindex', '0')
      svg().getBoundingClientRect = () => new DOMRect(100, 200, 300, 100)
    })

    it('moves the focus to the map, where Enter adds a marker at the center', async () => {
      const { placing } = await start()
      expect(document.activeElement).toBe(svg())
      press('Enter')
      expect(markers()).toEqual([{ kind: 'marker', target: 'Marker', props: { at: '25,25' } }])
      expect(placing.value).toBe(false)
      expect(document.activeElement).toBe(container)
      press('Enter')
      expect(markers()).toHaveLength(1)
    })

    it('moves the focus to the preview when the map takes none', async () => {
      svg().removeAttribute('tabindex')
      await start()
      expect(document.activeElement).toBe(container)
      press('Enter')
      expect(markers()).toHaveLength(1)
    })

    it('waits for a new press of Enter, on the map itself', async () => {
      const { placing } = await start()
      press('Enter', { repeat: true })
      const sceneButton = document.createElement('button')
      container.append(sceneButton)
      sceneButton.focus()
      press('Enter')
      expect(markers()).toEqual([])
      expect(placing.value).toBe(true)
    })

    it('gives the focus back when Escape or the button of the hint cancels', async () => {
      const { placing, cancel, startPlacing } = await start()
      press('Escape')
      expect(placing.value).toBe(false)
      expect(document.activeElement).toBe(opener)
      startPlacing()
      await nextTick()
      cancel()
      expect(document.activeElement).toBe(opener)
    })

    it('takes the focus after a panel that closes has given it back', async () => {
      const panelButton = document.createElement('button')
      document.body.append(panelButton)
      const { placing, startPlacing } = open()
      scope.run(() => whenever(placing, () => panelButton.focus()))
      startPlacing()
      await nextTick()
      expect(document.activeElement).toBe(svg())
      press('Escape')
      expect(document.activeElement).toBe(panelButton)
    })

    it('keeps the focus on the map when what had it is gone', async () => {
      await start()
      opener.remove()
      press('Escape')
      expect(document.activeElement).toBe(container)
    })
  })

  it.each<[string, () => void]>([
    ['the chart is no longer a map', () => {
      useChartConfig().chartType.value = ChartType.BarVertical
    }],
    ['the basemap has no coordinates', () => map.options.setOption('basemap', 'us-states-hex')],
    ['the map is empty', () => {
      useChartConfig().data.value = ''
    }],
  ])('stops when %s', async (_, change) => {
    const { placing, startPlacing } = open()
    startPlacing()
    await nextTick()
    expect(placing.value).toBe(true)
    change()
    await nextTick()
    expect(placing.value).toBe(false)
  })

  it('stops when the preview closes', () => {
    const { placing, startPlacing } = open()
    startPlacing()
    scope.stop()
    expect(placing.value).toBe(false)
  })
})
