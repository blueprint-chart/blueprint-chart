import type { EffectScope } from 'vue'
import { useChartHistory } from '@/stores/chartHistory'
import { useChartSession } from '@/stores/chartSession'
import { useEditorPanel } from '@/stores/editorPanel'
import { drawMarkers, point } from '@/utils/map/testPreview'
import { openMap } from '@/utils/map/testMap'
import { useMarkerDrag } from './useMarkerDrag'

vi.mock('@blueprint-chart/lib', async (importOriginal) => {
  const lib = await importOriginal<typeof import('@blueprint-chart/lib')>()
  const { lonLatOfPixel } = await import('@/utils/map/testPreview')
  return { ...lib, mapLonLatAt: lonLatOfPixel }
})

describe('useMarkerDrag', () => {
  let scope: EffectScope
  let container: HTMLElement
  let map: ReturnType<typeof openMap>

  const marker = (index: number) => container.querySelectorAll<SVGGElement>('.bc-map__marker')[index]
  const label = (index: number) => container.querySelectorAll<SVGGElement>('.bc-map__marker-label')[index]
  const placeOf = (index: number) => map.layers.value[index].props.at

  function press(key: string, init: KeyboardEventInit = {}, target: Element = container) {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    target.dispatchEvent(event)
    return event
  }

  /** The layers of the map start with its regions. */
  function open(ids: string[]) {
    localStorage.clear()
    map = openMap()
    ids.forEach((id, index) => map.addLayer('marker', id, { at: `${index},0`, color: 'red' }))
    container = drawMarkers(ids)
    useEditorPanel().selectTab('layers')
    scope = effectScope()
    scope.run(() => useMarkerDrag(ref(container)))
  }

  afterEach(() => scope.stop())

  it('dragging a marker updates its `at` once, on drop (one undo step)', async () => {
    open(['Paris', 'Rome'])
    const { undo, canUndo } = useChartHistory()
    useChartSession().createSession()
    await nextTick()

    const down = point(marker(1).firstElementChild!, 'pointerdown', 203, 190)
    expect(down.defaultPrevented).toBe(true)
    expect(map.pickedIndex.value).toBe(2)
    point(container, 'pointermove', 230, 200)
    point(container, 'pointermove', 253, 210)
    await nextTick()
    expect(placeOf(2)).toBe('1,0')
    expect(marker(1).getAttribute('style')).toContain('50px 20px')
    expect(label(1).getAttribute('style')).toContain('50px 20px')

    point(container, 'pointerup', 253, 210)
    await nextTick()
    expect(map.layers.value[2]).toEqual({ kind: 'marker', target: 'Rome', props: { at: '25,22', color: 'red' } })
    expect(placeOf(1)).toBe('0,0')
    expect(canUndo.value).toBe(true)
    undo()
    expect(placeOf(2)).toBe('1,0')
    await nextTick()
    expect(canUndo.value).toBe(false)
  })

  it('a click only selects the marker', () => {
    open(['Paris'])
    point(marker(0), 'pointerdown', 100, 100)
    point(container, 'pointerup', 101, 100)
    expect(map.pickedIndex.value).toBe(1)
    expect(placeOf(1)).toBe('0,0')
    expect(document.activeElement).toBe(container)
  })

  it('grabs a marker by the area around it on a touch screen', () => {
    open(['Paris'])
    const area = marker(0).querySelector('.bc-map__touch-area')!
    expect(point(area, 'touchstart', 115, 100).defaultPrevented).toBe(true)
    point(area, 'pointerdown', 115, 100)
    point(container, 'pointerup', 125, 100)
    expect(placeOf(1)).toBe('11,10')
  })

  it('grabs a marker by its label too', () => {
    open(['Paris'])
    point(label(0).firstElementChild!, 'pointerdown', 150, 100)
    point(container, 'pointerup', 160, 100)
    expect(placeOf(1)).toBe('11,10')
  })

  it('tells markers of the same name apart, past those that are not drawn', () => {
    open(['Paris', 'Paris', 'Paris'])
    marker(0).remove()
    label(1).remove()
    label(0).remove()
    point(marker(1), 'pointerdown', 300, 300)
    point(container, 'pointerup', 310, 300)
    expect([1, 2, 3].map(placeOf)).toEqual(['0,0', '1,0', '31,30'])
    point(label(0).firstElementChild!, 'pointerdown', 300, 300)
    point(container, 'pointerup', 320, 300)
    expect([1, 2, 3].map(placeOf)).toEqual(['0,0', '1,0', '32,30'])
  })

  it('leaves a marker that only a scene has alone', () => {
    open(['Paris'])
    marker(0).setAttribute('data-layer-index', '2')
    const down = point(marker(0), 'pointerdown', 100, 100)
    point(container, 'pointerup', 150, 100)
    expect(down.defaultPrevented).toBe(false)
    expect(placeOf(1)).toBe('0,0')
  })

  it('keeps the page from scrolling under the finger that holds a marker', () => {
    open(['Paris'])
    expect(point(marker(0), 'touchstart', 100, 100).defaultPrevented).toBe(true)
    expect(point(label(0), 'touchstart', 100, 100).defaultPrevented).toBe(true)
    expect(point(container.querySelector('svg')!, 'touchstart', 100, 100).defaultPrevented).toBe(false)
    useEditorPanel().selectTab('annotate')
    expect(point(marker(0), 'touchstart', 100, 100).defaultPrevented).toBe(false)
  })

  it('puts the marker back when it is dropped out of the map or the drag is cancelled', () => {
    open(['Paris'])
    for (const [type, x] of [['pointerup', -50], ['pointercancel', 150]] as const) {
      point(marker(0), 'pointerdown', 100, 100)
      point(container, 'pointermove', x, 100)
      point(container, type, x, 100)
      expect(placeOf(1)).toBe('0,0')
      expect(marker(0).getAttribute('style') ?? '').not.toContain('px')
    }
  })

  it('leaves the markers alone while another section is open', () => {
    open(['Paris'])
    useEditorPanel().selectTab('annotate')
    const down = point(marker(0), 'pointerdown', 100, 100)
    point(container, 'pointerup', 150, 100)
    expect(down.defaultPrevented).toBe(false)
    expect(placeOf(1)).toBe('0,0')
  })

  it('arrow keys nudge the selected marker by 1 px, shift+arrow by 10 px', () => {
    open(['Paris'])
    expect(press('ArrowRight').defaultPrevented).toBe(false)
    map.selectLayer(1)
    expect(press('ArrowRight').defaultPrevented).toBe(true)
    expect(placeOf(1)).toBe('10.1,10')
    press('ArrowUp', { shiftKey: true })
    expect(placeOf(1)).toBe('10,9')
    press('ArrowLeft', { ctrlKey: true })
    press('ArrowLeft', {}, container.querySelector('svg')!)
    press('a')
    expect(placeOf(1)).toBe('10,9')
  })
})
