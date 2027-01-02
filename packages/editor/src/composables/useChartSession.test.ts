import { ChartType, type ChartSample } from '@blueprint-chart/lib'
import { useChartSession } from './useChartSession'
import { useChartConfig } from '@/stores/chartConfig'
import { useDataTable } from '@/stores/dataTable'
import { useDataTransforms } from '@/stores/dataTransforms'
import { useChartTypeOptions } from '@/stores/chartTypeOptions'
import { useScenes } from '@/stores/scenes'
import { useUnparsedCode } from '@/stores/unparsedCode'

const VALID_BPC = `chart donut {
  title = "Pie of the year"
  description = "A circular tale"

  data {
    "Slice A" = 40
    "Slice B" = 30
    "Slice C" = 30
  }
}
`

describe('useChartSession › createFromDsl', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
    useChartConfig().reset()
    useDataTable().reset()
    useDataTransforms().reset()
    useChartTypeOptions().reset()
    useScenes().reset()
  })

  it('returns a non-null sessionId for valid BPC and populates the chart config', () => {
    const session = useChartSession()
    const newId = session.createFromDsl(VALID_BPC)

    expect(newId).not.toBeNull()
    expect(newId).toMatch(/^[a-zA-Z0-9]{11}$/)
    expect(session.sessionId.value).toBe(newId)

    const config = useChartConfig()
    expect(config.chartType.value).toBe(ChartType.Donut)
    expect(config.title.value).toBe('Pie of the year')

    // Session was persisted under its new id.
    const stored = localStorage.getItem(`blueprint-chart:${newId}`)
    expect(stored).not.toBeNull()
    expect(stored!.trimStart().startsWith('chart')).toBe(true)
  })

  it('returns null for invalid BPC and leaves stores untouched', () => {
    const session = useChartSession()
    const config = useChartConfig()
    const beforeType = config.chartType.value
    const beforeTitle = config.title.value

    const result = session.createFromDsl('this is not valid bpc !!!')

    expect(result).toBeNull()
    expect(session.sessionId.value).toBe('')
    expect(config.chartType.value).toBe(beforeType)
    expect(config.title.value).toBe(beforeTitle)

    // No localStorage entry was written.
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key && key.startsWith('blueprint-chart:')) {
        keys.push(key)
      }
    }
    expect(keys).toEqual([])
  })

  it('returns null for an empty string', () => {
    const session = useChartSession()
    const result = session.createFromDsl('')

    expect(result).toBeNull()
    expect(session.sessionId.value).toBe('')
  })
})

describe('useChartSession › code with a syntax error', () => {
  const BROKEN = 'chart map {\n  title = "Broken map"\n  region { }\n}'
  const storedCode = (id: string) => localStorage.getItem(`blueprint-chart:${id}`)

  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
  })

  it('is stored as it is and opened again', () => {
    const session = useChartSession()
    const id = session.createFromUnparsed(BROKEN)
    session.save()
    expect(storedCode(id)).toBe(BROKEN)

    const savedSheetId = session.sheetId.value
    session.prepareNew()
    expect(useUnparsedCode().unparsedCode.value).toBeNull()
    expect(session.loadUnparsed(id)).toBe(true)
    expect(useUnparsedCode().unparsedCode.value).toBe(BROKEN)
    expect(session.sheetId.value).toBe(savedSheetId)
  })

  it('does not follow into another chart', () => {
    const session = useChartSession()
    const id = session.createFromDsl(VALID_BPC)!
    session.createFromUnparsed(BROKEN)
    expect(session.loadChart(id)).toBe(true)
    session.save()
    expect(storedCode(id)).toContain('Pie of the year')
  })

  it('gives way to a chart made from new data', async () => {
    const session = useChartSession()
    const id = session.createFromUnparsed(BROKEN)
    useDataTable().loadBpc('"A" = 1')
    await nextTick()
    expect(storedCode(id)).toContain('chart ')
    expect(storedCode(id)).not.toContain('region {')
  })

  it('gives way to a sample without data', async () => {
    const session = useChartSession()
    const id = session.createFromUnparsed(BROKEN)
    const dsl = 'chart map { title = "Landmarks" marker "Paris" { at = "2.35,48.85" } }'
    session.loadSample({ tsvData: '', dsl } as ChartSample)
    await nextTick()
    expect(storedCode(id)).toContain('title = "Landmarks"')
  })

  it('is still listed and opened once emptied', () => {
    const session = useChartSession()
    const id = session.createFromUnparsed(BROKEN)
    useUnparsedCode().unparsedCode.value = ''
    session.save()

    session.prepareNew()
    const listedIds = session.listSavedCharts().map(chart => chart.id)
    expect(listedIds).toEqual([id])
    expect(session.loadUnparsed(id)).toBe(true)
    expect(useUnparsedCode().unparsedCode.value).toBe('')
  })

  it('keeps the stored source details of the chart while it is edited', () => {
    const session = useChartSession()
    const meta = { savedAt: '2026-01-01', sheetId: 'sheet', rawInput: 'City\tValue\nParis\t1', sourceFormat: 'delimited', columnTypes: ['string', 'number'] }
    localStorage.setItem('blueprint-chart:broken', BROKEN)
    localStorage.setItem('blueprint-chart:broken:meta', JSON.stringify(meta))

    session.loadUnparsed('broken')
    useUnparsedCode().unparsedCode.value = `${BROKEN}\n`
    session.save()

    const storedMeta = JSON.parse(localStorage.getItem('blueprint-chart:broken:meta')!)
    expect(storedCode('broken')).toBe(`${BROKEN}\n`)
    expect(storedMeta).toEqual({ ...meta, savedAt: session.lastSavedAt.value, sheetNumber: null })
  })

  it('is still listed and opened when it starts like JSON', () => {
    const session = useChartSession()
    const code = '{ "title": "Not a chart" }'
    const truncated = '{ chart map'
    const ids = [session.createFromUnparsed(code), session.createFromUnparsed(truncated)]
    session.prepareNew()

    const listedIds = session.listSavedCharts().map(chart => chart.id)
    expect(listedIds.sort()).toEqual([...ids].sort())
    expect(session.loadChart(ids[1])).toBe(false)
    expect(session.loadUnparsed(ids[1])).toBe(true)
    expect(useUnparsedCode().unparsedCode.value).toBe(truncated)
    expect(session.loadUnparsed(ids[0])).toBe(true)
  })

  it('is not mistaken for the other data of the app', () => {
    const session = useChartSession()
    const slugs = ['cloud-index', 'palettes', 'category-colors', 'export-preview-context', 'panel:v3', 'chart:meta']
    for (const slug of slugs) {
      localStorage.setItem(`blueprint-chart:${slug}`, 'article')
      expect(session.loadUnparsed(slug)).toBe(false)
    }
    expect(session.listSavedCharts()).toEqual([])
  })

  it('is not found for a missing chart', () => {
    expect(useChartSession().loadUnparsed('missing')).toBe(false)
  })
})
