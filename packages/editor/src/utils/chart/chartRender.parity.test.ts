import { astToDefinition, parse, resolveScene, samples } from '@blueprint-chart/lib'
import { useChartConfig } from '@/composables/useChartConfig'
import { readRenderSnapshot } from '@/composables/useChartPreview'
import { useChartTypeOptions } from '@/composables/useChartTypeOptions'
import { useDataTable } from '@/composables/useDataTable'
import { useDataTransforms } from '@/composables/useDataTransforms'
import { useDslSync } from '@/composables/useDslSync'
import { useScenes } from '@/composables/useScenes'
import { buildChartRender, snapshotFromState } from './chartRender'
import { parseChartState } from './chartState'

const inline = [
  {
    name: 'frame text and layout',
    dsl: `chart bar-vertical {
  title = "T"
  description = "D"
  byline = "B"
  note = "N"
  source = "S"
  sourceUrl = "https://example.com"
  sizing = fixed
  heightMode = aspect-ratio
  transparentBackground = true
  data {
    "A" = 1
    "B" = 2
  }
}`,
  },
  {
    name: 'allowDarkMode false',
    dsl: `chart bar-vertical {
  allowDarkMode = false
  data {
    "A" = 1
    "B" = 2
  }
}`,
  },
  {
    name: 'transform pipeline',
    dsl: `chart bar-vertical {
  data {
    "A" = 3
    "B" = 1
    "C" = 2
  }
  transform sort {
    column = "value"
    direction = descending
  }
}`,
  },
  {
    name: 'scenes with a scene-only annotation',
    dsl: `chart bar-vertical {
  data {
    "A" = 1
    "B" = 2
  }
  scene "First" {
    title = "Scene title"
    annotation "B" {
      text = "Only in the scene"
    }
  }
}`,
  },
  {
    name: 'chart and scene overlays',
    dsl: `chart bar-vertical {
  data {
    "A" = 1
    "B" = 2
    "C" = 3
  }
  overlay "A" "B" {
    title = "Band"
    opacity = 30
    pattern = stripes
  }
  scene "First" {
    overlay "C" {
      color = "#ff0000"
    }
  }
}`,
  },
]

const cases = [
  ...samples.map(s => ({ name: s.id, dsl: s.dsl })),
  ...inline,
]

describe('buildChartRender parity', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useChartConfig().reset()
    useChartTypeOptions().reset()
    useScenes().reset()
    useDataTable().reset()
    useDataTransforms().reset()
  })

  it.each(cases)('matches the store-backed render for $name', ({ dsl }) => {
    expect(useDslSync().applyDsl(dsl).success).toBe(true)
    expect(buildChartRender(snapshotFromState(parseChartState(dsl)))).toEqual(buildChartRender(readRenderSnapshot()))
  })

  it('carries overlays into the editor-side render', () => {
    const { dsl } = inline.find(c => c.name === 'chart and scene overlays')!
    expect(useDslSync().applyDsl(dsl).success).toBe(true)
    const stateRender = buildChartRender(snapshotFromState(parseChartState(dsl)))
    const storeRender = buildChartRender(readRenderSnapshot())
    const stateOverlays = stateRender.kind === 'chart' ? stateRender.definition.overlays : undefined
    const storeOverlays = storeRender.kind === 'chart' ? storeRender.definition.overlays : undefined
    expect(stateOverlays?.filter(overlay => !overlay.hidden)).toHaveLength(1)
    expect(storeOverlays).toEqual(stateOverlays)
  })

  it('draws the data of the published chart when several scenes have transforms', () => {
    const dsl = `chart bar-grouped {
  data {
    series = "X","Y"
    "A" = 3,4
    "B" = 1,2
  }
  scene "First" {
    transform hide-columns {
      columns = "X"
    }
  }
  scene "Second" {
    transform sort {
      column = "Y"
    }
  }
}`
    const snapshot = snapshotFromState(parseChartState(dsl))
    const render = buildChartRender({ ...snapshot, activeIndex: 1 })
    const definition = astToDefinition(parse(dsl))
    const published = resolveScene(definition, 1)
    const drawn = render.kind === 'chart' ? render.definition.data : undefined
    expect(drawn?.labels).toEqual(published.data.labels)
    expect(drawn?.values).toEqual(published.data.values)
    expect(drawn?.series).toEqual(published.data.series)
  })

  it.each([
    {
      name: 'a scene that inherits its data',
      dsl: `chart map {
  data { "France" = 10 }
  regions { sharedScale = true }
  scene { title = "Same data" }
  scene { data { "France" = 20 } }
}`,
      values: [[10], [10], [20]],
    },
    {
      name: 'a scene that leaves a row off the map',
      dsl: `chart map {
  data { "France" = 10 "World" = 90 }
  regions { sharedScale = true }
  scene { leaveOff = "World" }
}`,
      values: [[10, 90], [10]],
    },
    {
      name: 'a chart that is only a map in a scene',
      dsl: `chart bar-vertical {
  data { "France" = 10 }
  scene { type = map data { "France" = 20 } regions { sharedScale = true } }
}`,
      values: [[20]],
    },
  ])('shares the scale of every map frame while the last scene is on screen, for $name', ({ dsl, values }) => {
    expect(useDslSync().applyDsl(dsl).success).toBe(true)
    const { scenes, setActive } = useScenes()
    setActive(scenes.value.length - 1)
    const render = buildChartRender(readRenderSnapshot())
    const frames = render.kind === 'chart' ? render.definition.mapFrames ?? [] : []
    expect(frames.map(({ data }) => data.values)).toEqual(values)
  })

  it('hides scene-only annotations in the base state', () => {
    const { dsl } = inline.find(c => c.name === 'scenes with a scene-only annotation')!
    const render = buildChartRender(snapshotFromState(parseChartState(dsl)))
    expect(render.kind === 'chart' && render.definition.annotations).toEqual([])
  })
})
