import { useDisabledSteps } from './useDisabledSteps'
import { useChartSession } from './useChartSession'
import { useDslSync } from './useDslSync'

function readDisabledSteps(code: string): number[] {
  const { success } = useDslSync().applyDsl(code)
  expect(success).toBe(true)
  return useDisabledSteps().value
}

describe('useDisabledSteps', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
  })

  it('opens every step of a chart with data', () => {
    expect(readDisabledSteps('chart bar-vertical { data { "A" = 1 } }')).toEqual([])
  })

  it('closes Visualize and Export when there is nothing to draw', () => {
    expect(readDisabledSteps('chart bar-vertical { }')).toEqual([1, 2])
  })

  it('closes only Export for an unknown chart type, so that its code can be fixed', () => {
    expect(readDisabledSteps('chart columns { data { "A" = 1 } }')).toEqual([2])
  })

  it('closes only Export for code with a syntax error, so that it can be fixed', () => {
    useChartSession().createFromUnparsed('chart map { region { } }')
    expect(useDisabledSteps().value).toEqual([2])
  })
})
