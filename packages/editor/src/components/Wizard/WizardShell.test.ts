import { shallowMount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { NavigationStepperTabs } from '@blueprint-chart/ui'
import { useDslOutput } from '@/composables/useDslOutput'
import { useDslSync } from '@/composables/useDslSync'
import { useChartConfig } from '@/stores/chartConfig'
import { useChartSession } from '@/stores/chartSession'
import { useChartTypeOptions } from '@/stores/chartTypeOptions'
import { useDataTable } from '@/stores/dataTable'
import { TransformType, useDataTransforms } from '@/stores/dataTransforms'
import { useScenes } from '@/stores/scenes'
import { resolveScene } from '@/utils/scenes'
import WizardShell from './WizardShell.vue'

describe('WizardShell', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  function disabledStepsOf(source: string) {
    useDslSync().applyDsl(source)
    const LayoutPageHeader = { template: '<div><slot name="center" /></div>' }
    const wrapper = shallowMount(WizardShell, { global: { stubs: { LayoutPageHeader } } })
    return wrapper.findComponent(NavigationStepperTabs).props('disabledSteps')
  }

  it.each([
    'center = "4.84,45.76" zoom = 12 tiles = "dark"',
    'marker "Lyon" { at = "4.84,45.76" }',
    'annotation "FRA" { text = "France" }',
  ])('opens Visualize and Export for a map without data when only a scene has: %s', (content) => {
    const source = `chart map { basemap = "none" scene "Intro" { } scene "Lyon" { ${content} } }`
    expect(disabledStepsOf(source)).toEqual([])
  })

  it('keeps Visualize and Export closed when no scene draws without data', () => {
    expect(disabledStepsOf('chart map { scene "Empty" { } }')).toEqual([1, 2])
  })

  it('closes Visualize and Export when the code loses its data', () => {
    useDslSync().applyDsl('chart map { data { "France" = 5 } }')
    expect(disabledStepsOf('chart map { }')).toEqual([1, 2])
  })

  it('keeps Visualize and Export open when only a scene has data', () => {
    useDslSync().applyDsl('chart map { data { "France" = 5 } }')
    expect(disabledStepsOf('chart map { scene "Own" { data { "Japan" = 7 } } }')).toEqual([])
  })
})

describe('WizardShell with a scene being edited', () => {
  const SOURCE = `chart bar-vertical {
    data { "A" = 1 "B" = 2 }
    transform sort { column = "value" }
    scene "One" { transform transpose { } }
    scene "Two" { title = "Two" }
  }`

  beforeEach(() => {
    setActivePinia(createPinia())
  })

  async function openWizard(step: string, source = SOURCE) {
    useDslSync().applyDsl(source)
    useChartSession().sessionId.value = 'abc'
    const routes = [{ path: '/edit/:id/:step', component: WizardShell }, { path: '/charts', component: WizardShell }]
    const router = createRouter({ history: createMemoryHistory(), routes })
    await router.push(`/edit/abc/${step}`)
    const wrapper = shallowMount(WizardShell, { global: { plugins: [router] } })
    const goTo = (nextStep: string) => router.push(`/edit/abc/${nextStep}`)
    return { goTo, router, wrapper }
  }

  const typesOf = (steps: { type: string }[] = []) => steps.map(({ type }) => type)
  const chartPart = (dsl: string) => dsl.split(/\bscene\b/)[0]

  it('keeps the scene after a visit to Data', async () => {
    const { goTo } = await openWizard('visualize')
    const { activeIndex, setActive } = useScenes()
    setActive(1)
    await goTo('data')
    await goTo('visualize')
    expect(activeIndex.value).toBe(1)
  })

  it.each(['visualize', 'export'])('keeps the transforms of the scene and of the chart apart when Data leads to %s', async (nextStep) => {
    const { goTo } = await openWizard('visualize')
    const { scenes, setActive } = useScenes()
    const { steps, addStep } = useDataTransforms()
    setActive(0)
    await goTo('data')
    expect(typesOf(steps.value)).toEqual(['transpose'])

    addStep(TransformType.HideColumns, { columns: 'B' })
    await goTo(nextStep)
    expect(typesOf(scenes.value[0].transforms)).toEqual(['transpose', 'hide-columns'])
    expect(typesOf(steps.value)).toEqual(['sort'])
  })

  it('keeps the transforms apart when the wizard closes on Data', async () => {
    const { goTo, router, wrapper } = await openWizard('visualize')
    const { steps } = useDataTransforms()
    useScenes().setActive(0)
    await goTo('data')
    await router.push('/charts')
    wrapper.unmount()
    expect(typesOf(steps.value)).toEqual(['sort'])
  })

  it('saves the transforms of the scene in the scene while Data is open', async () => {
    const { goTo } = await openWizard('visualize')
    useScenes().setActive(1)
    await goTo('data')
    useDataTransforms().addStep(TransformType.HideColumns, { columns: 'B' })

    const dsl = useDslOutput().generateDsl()
    const lastScene = dsl.split(/\bscene\b/).at(-1)
    expect(chartPart(dsl)).toContain('transform sort {')
    expect(chartPart(dsl)).not.toContain('transform hide-columns {')
    expect(lastScene).toContain('transform hide-columns {')
  })

  it('leaves a scene that inherits its transforms as it is', async () => {
    const { goTo } = await openWizard('visualize')
    const { scenes, setActive } = useScenes()
    setActive(1)
    await goTo('data')
    await goTo('visualize')
    expect(scenes.value[1].transforms).toBeUndefined()
  })

  it('gives a scene its inherited transforms back when its only step is removed', async () => {
    const { goTo } = await openWizard('visualize', `chart bar-vertical {
      data { "A" = 1 "B" = 2 }
      scene "One" { transform hide-columns { columns = "B" } }
      scene "Two" { transform sort { column = "value" } }
    }`)
    const { scenes, setActive } = useScenes()
    const { steps, removeStep } = useDataTransforms()
    const shownTypes = () => typesOf(resolveScene(scenes.value, 1)?.transforms)
    setActive(1)
    await goTo('data')
    removeStep(steps.value[0].id)
    await goTo('visualize')
    expect(shownTypes()).toEqual(['hide-columns'])

    const dsl = useDslOutput().generateDsl()
    useDslSync().applyDsl(dsl)
    expect(shownTypes()).toEqual(['hide-columns'])
  })

  it('does not give the transforms of a removed scene to the next one', async () => {
    const { goTo } = await openWizard('visualize')
    const { scenes, setActive, remove } = useScenes()
    setActive(0)
    await goTo('data')
    remove(0)
    await goTo('visualize')
    expect(scenes.value[0].transforms).toBeUndefined()
  })

  it('writes a new chart type and its options to the chart', async () => {
    const { goTo } = await openWizard('visualize', `chart bar-vertical {
      valueLabels = true
      data { "A" = 1 "B" = 2 }
      scene "One" { title = "One" }
    }`)
    const { scenes, setActive } = useScenes()
    setActive(0)
    await goTo('data')
    useDataTable().loadParsed({ columns: ['Label', 'X', 'Y'], rows: [['A', '1', '2']] })
    await goTo('visualize')

    const { chartType } = useChartConfig()._base
    expect(chartType.value).not.toBe('bar-vertical')
    expect(useChartTypeOptions().store[chartType.value]).toMatchObject({ valueLabels: true })
    expect(scenes.value[0].chartTypeOptions).toBeUndefined()
  })
})
