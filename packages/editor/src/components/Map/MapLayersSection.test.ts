import { flushPromises, mount } from '@vue/test-utils'
import { loadBasemap } from '@blueprint-chart/lib'
import { useDslOutput } from '@/composables/useDslOutput'
import { useDslSync } from '@/composables/useDslSync'
import { useChartConfig } from '@/stores/chartConfig'
import { useChartTypeOptions } from '@/stores/chartTypeOptions'
import { useMapLayers } from '@/stores/mapLayers'
import { useScenes } from '@/stores/scenes'
import { WORLD } from '@/utils/map/testBasemap'
import { findButton, openMap } from '@/utils/map/testMap'
import MapColorScaleFields from './MapColorScaleFields.vue'
import MapLayerAddMenu from './MapLayerAddMenu.vue'
import MapLayersSection from './MapLayersSection.vue'

vi.mock('@blueprint-chart/lib', async (importOriginal) => {
  const lib = await importOriginal<typeof import('@blueprint-chart/lib')>()
  return { ...lib, loadBasemap: vi.fn() }
})

async function open(options: { attachTo?: Element } = {}) {
  const wrapper = mount(MapLayersSection, { ...options, global: { stubs: { MapBasemapBrowser: true } } })
  await flushPromises()
  return wrapper
}

type Wrapper = Awaited<ReturnType<typeof open>>

const rowLabels = (wrapper: Wrapper, list = '.map-layer-list') => wrapper.findAll(`${list} .map-layer-row__select`).map(row => row.text())

function isNamed(root: Element, control: Element): boolean {
  const hasOwnName = control.hasAttribute('aria-label') || control.hasAttribute('title') || control.textContent?.trim()
  const hasLabel = control.id !== '' && root.querySelector(`label[for="${control.id}"]`)
  return Boolean(hasOwnName || hasLabel || control.closest('label'))
}

describe('MapLayersSection', () => {
  beforeEach(() => {
    vi.mocked(loadBasemap).mockReset().mockResolvedValue(WORLD)
    openMap()
  })

  it('lists the layers of the chart in drawing order with a visibility toggle and a remove button', async () => {
    const { addLayer, layers } = useMapLayers()
    addLayer('inset')
    addLayer('symbols')
    addLayer('area', 'Japan')
    addLayer('marker', 'Paris')
    addLayer('geometry', 'districts', { topojson: '{}' })
    const wrapper = await open()
    expect(rowLabels(wrapper)).toEqual(['Regions', 'Highlighted area: Japan', 'Symbols', 'Inset'])
    expect(rowLabels(wrapper, '.map-markers-section')).toEqual(['Paris'])
    for (const row of wrapper.findAll('.map-layer-row')) {
      expect(row.find('.map-layer-row__toggle').attributes('aria-label')).toMatch(/^Hide /)
      expect(row.find('.map-layer-row__remove').attributes('aria-label')).toMatch(/^Remove /)
    }

    await findButton(wrapper, 'Remove Symbols').trigger('click')
    expect(layers.value.map(({ kind }) => kind)).toEqual(['regions', 'inset', 'area', 'marker', 'geometry'])
  })

  it('toggling visibility writes visible = "false" and removes the key when shown again', async () => {
    const { getLayer } = useMapLayers()
    const wrapper = await open()
    await findButton(wrapper, 'Hide Regions').trigger('click')
    expect(getLayer('regions')?.props.visible).toBe('false')
    await findButton(wrapper, 'Show Regions').trigger('click')
    expect(getLayer('regions')?.props).not.toHaveProperty('visible')
  })

  it('selecting a layer row opens its settings; the selection survives a DSL round trip', async () => {
    useMapLayers().addLayer('symbols')
    const wrapper = await open()
    expect(wrapper.find('#map-regions-value').exists()).toBe(true)
    await findButton(wrapper, 'Symbols').trigger('click')
    expect(wrapper.find('.map-symbols-section').exists()).toBe(true)
    expect(wrapper.find('#map-regions-value').exists()).toBe(false)

    const dsl = useDslOutput().generateDsl()
    expect(useDslSync().applyDsl(dsl).success).toBe(true)
    await flushPromises()
    expect(wrapper.find('.map-symbols-section').exists()).toBe(true)
    expect(findButton(wrapper, 'Symbols').attributes('aria-pressed')).toBe('true')
  })

  it('edits, hides and removes the right one of two lines without a name', async () => {
    const { addLayer, layers } = useMapLayers()
    addLayer('path', undefined, { label: 'North' })
    addLayer('path', undefined, { label: 'South' })
    const wrapper = await open()
    await findButton(wrapper, 'Line: South').trigger('click')
    await wrapper.find('#map-shape-label').setValue('Border')
    await findButton(wrapper, 'Hide Line: Border').trigger('click')
    expect(layers.value.slice(1).map(({ props }) => props)).toEqual([{ label: 'North' }, { label: 'Border', visible: 'false' }])

    await findButton(wrapper, 'Remove Line: North').trigger('click')
    expect(layers.value.slice(1).map(({ props }) => props.label)).toEqual(['Border'])
    expect(wrapper.find<HTMLInputElement>('#map-shape-label').element.value).toBe('Border')
  })

  it('opens the settings of a marker', async () => {
    useMapLayers().addLayer('marker', 'Paris', { at: '2.35,48.85' })
    const wrapper = await open()
    await findButton(wrapper, 'Paris').trigger('click')
    expect(wrapper.find<HTMLInputElement>('#map-marker-name').element.value).toBe('Paris')
    expect(wrapper.find('.map-regions-section').exists()).toBe(false)
  })

  it('opens the settings of a layer that was just added', async () => {
    const wrapper = await open()
    wrapper.findComponent(MapLayerAddMenu).vm.$emit('add', 'inset')
    await nextTick()
    expect(wrapper.find('.map-inset-section').exists()).toBe(true)
  })

  it('color scale fields are shared: same controls under regions and symbols', async () => {
    useMapLayers().addLayer('symbols', undefined, { color: 'Rate' })
    const wrapper = await open()
    const labels = () => wrapper.findComponent(MapColorScaleFields).findAll('label, legend').map(label => label.text())
    const underRegions = labels()
    await findButton(wrapper, 'Symbols').trigger('click')
    expect(underRegions).toEqual(expect.arrayContaining(['Scale', 'Steps', 'Classes', 'Palette']))
    expect(labels()).toEqual(underRegions)
  })

  it('a map with tiles only (basemap none) hides region-specific sections', async () => {
    const { options, addLayer } = openMap()
    options.setOption('basemap', 'none')
    options.setOption('tiles', 'light')
    addLayer('symbols')
    const wrapper = await open()
    expect(wrapper.find('.map-match-section').exists()).toBe(false)
    expect(wrapper.find('.map-regions-section').exists()).toBe(false)
    expect(wrapper.find('.map-locator-section').exists()).toBe(true)
    expect(rowLabels(wrapper)).toEqual(['Symbols'])
    expect(wrapper.find('.map-symbols-section').exists()).toBe(true)
    await wrapper.find('#map-symbols-size').setValue('Total')
    expect(useMapLayers().getLayer('symbols')?.props).toEqual({ size: 'Total' })
    expect(useMapLayers().getLayer('regions')?.props).toEqual({ value: 'Rate' })
  })

  it('removes a geometry along with the last layer that draws it', async () => {
    const { addLayer, layers } = useMapLayers()
    addLayer('geometry', 'border', { topojson: '{}' })
    addLayer('path', undefined, { label: 'North', geometry: 'border' })
    addLayer('path', undefined, { label: 'South', geometry: 'border' })
    const wrapper = await open()
    await findButton(wrapper, 'Remove Line: North').trigger('click')
    expect(layers.value.map(({ kind }) => kind)).toEqual(['regions', 'geometry', 'path'])
    await findButton(wrapper, 'Remove Line: South').trigger('click')
    expect(layers.value.map(({ kind }) => kind)).toEqual(['regions'])
  })

  it('leaves the matching out of a map without a regions layer', async () => {
    const wrapper = await open()
    expect(wrapper.find('.map-match-section').exists()).toBe(true)
    await findButton(wrapper, 'Remove Regions').trigger('click')
    expect(wrapper.find('.map-match-section').exists()).toBe(false)
    expect(wrapper.find('.map-layer-row').exists()).toBe(false)
  })

  describe('one click on the raw count warning', () => {
    async function switchToSymbols(data: string) {
      useChartConfig().data.value = data
      const wrapper = await open({ attachTo: document.body })
      await findButton(wrapper, 'Switch to symbols').trigger('click')
      await flushPromises()
      return wrapper
    }

    it('turns the regions into symbols and removes the matching', async () => {
      const wrapper = await switchToSymbols('series = "Cases"\n"France" = 68000\n"Japan" = 12000')
      expect(useMapLayers().layers.value).toEqual([{ kind: 'symbols', props: {} }])
      expect(wrapper.find('.map-match-section').exists()).toBe(false)
      expect(wrapper.find('.map-symbols-section').exists()).toBe(true)
      expect(document.activeElement).toBe(findButton(wrapper, 'Symbols').element)
      wrapper.unmount()
    })

    it('places the symbols by city when no row is a region', async () => {
      const wrapper = await switchToSymbols('series = "Cases"\n"Paris" = 68000\n"Tokyo" = 12000')
      expect(useMapLayers().layers.value).toEqual([{ kind: 'symbols', props: { at: 'place' } }])
      wrapper.unmount()
    })
  })

  describe('data that no layer shows', () => {
    const HINT = '.map-unshown-data'

    it.each([
      ['Add regions', 'regions', '.map-regions-section'],
      ['Add symbols', 'symbols', '.map-symbols-section'],
    ])('is reported, and "%s" shows it', async (button, kind, settings) => {
      const wrapper = await open()
      expect(wrapper.find(HINT).exists()).toBe(false)
      await findButton(wrapper, 'Remove Regions').trigger('click')
      expect(wrapper.find(HINT).text()).toContain('The map does not show your data.')
      await findButton(wrapper, button).trigger('click')
      expect(useMapLayers().layers.value.map(layer => layer.kind)).toEqual([kind])
      expect(wrapper.find(HINT).exists()).toBe(false)
      expect(wrapper.find(settings).exists()).toBe(true)
    })

    it('is not reported on a map without data', async () => {
      useMapLayers().removeLayer('regions')
      useChartConfig().data.value = ''
      const wrapper = await open()
      expect(wrapper.find(HINT).exists()).toBe(false)
    })

    it('is not reported in a scene that adds a layer for it', async () => {
      useMapLayers().removeLayer('regions')
      const { add, update, setActive } = useScenes()
      add()
      update(0, { layers: [{ kind: 'symbols', props: {} }] })
      const wrapper = await open()
      expect(wrapper.find(HINT).exists()).toBe(true)
      setActive(0)
      await nextTick()
      expect(wrapper.find(HINT).exists()).toBe(false)
    })

    it('can only be shown by symbols on a map without a basemap', async () => {
      useChartTypeOptions().setOption('basemap', 'none')
      const wrapper = await open()
      const buttons = wrapper.findAll(`${HINT} button`).map(button => button.text())
      expect(buttons).toEqual(['Add symbols'])
    })
  })

  it('opens the layers of the active scene', async () => {
    const wrapper = await open()
    expect(wrapper.find('.map-view-fields').exists()).toBe(true)
    expect(wrapper.find('.map-scene-layers').exists()).toBe(false)
    useScenes().add()
    useScenes().setActive(0)
    await nextTick()
    expect(wrapper.find('.map-scene-layers').exists()).toBe(true)
  })

  it('every control has a label and is reachable by keyboard', async () => {
    const { addLayer, layers, selectLayer } = useMapLayers()
    addLayer('symbols', undefined, { color: 'Rate', shape: 'arrow', at: 'lonlat' })
    addLayer('area', 'Japan')
    addLayer('path')
    addLayer('inset')
    addLayer('marker', 'Paris', { style: 'icon' })
    const wrapper = await open()
    const root: Element = wrapper.element
    for (const index of layers.value.keys()) {
      selectLayer(index)
      await flushPromises()
      const controls = [...root.querySelectorAll('button, input, select')]
      const unnamed = controls.filter(control => !isNamed(root, control))
      const unreachable = controls.filter(control => control.getAttribute('tabindex') === '-1')
      expect(unnamed.map(control => control.outerHTML)).toEqual([])
      expect(unreachable.map(control => control.outerHTML)).toEqual([])
    }
  })
})
