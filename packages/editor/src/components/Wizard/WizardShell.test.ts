import { shallowMount } from '@vue/test-utils'
import { NavigationStepperTabs } from '@blueprint-chart/ui'
import { useDslSync } from '@/composables/useDslSync'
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
