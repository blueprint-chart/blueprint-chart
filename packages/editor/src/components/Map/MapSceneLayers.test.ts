import { mount } from '@vue/test-utils'
import { parse, validateChart } from '@blueprint-chart/lib'
import { useDslOutput } from '@/composables/useDslOutput'
import { useDslSync } from '@/composables/useDslSync'
import { useScenes } from '@/stores/scenes'
import { findCheckbox, openMap } from '@/utils/map/testMap'
import MapSceneLayers from './MapSceneLayers.vue'

describe('MapSceneLayers', () => {
  function open() {
    const map = openMap()
    map.addLayer('symbols')
    const { add, setActive, scenes } = useScenes()
    add()
    add()
    setActive(0)
    const wrapper = mount(MapSceneLayers)
    const layersOf = (index: number) => scenes.value[index].layers ?? []
    return { ...map, wrapper, setActive, layersOf }
  }

  const dsl = () => useDslOutput().generateDsl()

  it('hiding a layer in a scene writes `symbols { visible = "false" }` inside that scene', async () => {
    const { wrapper, layers, layersOf } = open()
    await findCheckbox(wrapper, 'Symbols').setValue(false)
    expect(layersOf(0)).toEqual([{ kind: 'symbols', props: { visible: 'false' } }])
    expect(layersOf(1)).toEqual([])
    expect(layers.value[1].props).toEqual({})
    expect(dsl()).toMatch(/scene \{\s+symbols \{\s+visible = "false"\s+\}\s+\}/)

    await findCheckbox(wrapper, 'Symbols').setValue(true)
    expect(layersOf(0)).toEqual([])
  })

  it('shows again a layer that an earlier scene hides', async () => {
    const { wrapper, setActive, layersOf } = open()
    await findCheckbox(wrapper, 'Symbols').setValue(false)
    setActive(1)
    await nextTick()
    expect(findCheckbox(wrapper, 'Symbols').element.checked).toBe(false)
    await findCheckbox(wrapper, 'Symbols').setValue(true)
    expect(layersOf(1)).toEqual([{ kind: 'symbols', props: { visible: 'true' } }])
  })

  it('choosing another column in a scene writes `regions { value = "..." }` inside that scene', async () => {
    const { wrapper, layers, layersOf } = open()
    const select = wrapper.find<HTMLSelectElement>('#map-scene-layers-value')
    expect(select.element.value).toBe('Rate')
    await select.setValue('Total')
    expect(layersOf(0)).toEqual([{ kind: 'regions', props: { value: 'Total' } }])
    expect(layers.value[0].props.value).toBe('Rate')
    expect(dsl()).toMatch(/scene \{\s+regions \{\s+value = "Total"\s+\}\s+\}/)
    await select.setValue('')
    expect(layersOf(0)).toEqual([{ kind: 'regions', props: { value: '' } }])
    await select.setValue('Rate')
    expect(layersOf(0)).toEqual([])
  })

  it('scene layer overrides round-trip through the BPC', async () => {
    const { wrapper, layersOf } = open()
    await findCheckbox(wrapper, 'Symbols').setValue(false)
    await wrapper.find('#map-scene-layers-value').setValue('Total')
    const written = dsl()
    const before = layersOf(0)
    expect(useDslSync().applyDsl(written).success).toBe(true)
    expect(layersOf(0)).toEqual(before)
    const writtenScenes = written.slice(written.indexOf('scene {'))
    expect(dsl().endsWith(writtenScenes)).toBe(true)
    expect(validateChart(parse(written)).errors).toEqual([])
  })

  it('lists the layers a scene adds, and hides them there', async () => {
    const { wrapper, setActive, layersOf } = open()
    useDslSync().applyDsl('chart map { regions { } scene "One" { marker "Paris" { at = "2,48" } } scene "Two" { } }')
    setActive(1)
    await nextTick()
    await findCheckbox(wrapper, 'Marker: Paris').setValue(false)
    expect(layersOf(1)).toEqual([{ kind: 'marker', target: 'Paris', props: { visible: 'false' } }])
    expect(layersOf(0)).toEqual([{ kind: 'marker', target: 'Paris', props: { at: '2,48' } }])
  })
})
