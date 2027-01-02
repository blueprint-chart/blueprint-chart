import { useChartConfig } from '@/stores/chartConfig'
import { useDataTable } from '@/stores/dataTable'
import { useDataTransforms } from '@/stores/dataTransforms'
import { useChartTypeOptions } from '@/stores/chartTypeOptions'
import { useMapLayers } from '@/stores/mapLayers'
import { readDecimalSeparator, useParseOptions } from '@/stores/parseOptions'
import { useUnparsedCode } from '@/stores/unparsedCode'
import { useScenes } from '@/stores/scenes'
import { useDslSync } from '@/composables/useDslSync'
import { useDslOutput } from '@/composables/useDslOutput'
import { parseDelimited, type ColumnType } from '@/composables/useDataParser'
import type { DatasetSource } from '@/utils/datasets'
import { randomUUID } from '@/utils/uuid'
import { parse, propertyMap, type ChartSample, toBool, unescapeDslString } from '@blueprint-chart/lib'
import { CATEGORY_COLORS_KEY, CUSTOM_PALETTES_KEY, EXPORT_PREVIEW_CONTEXT_KEY } from '@/stores/storageKeys'

/**
 * Bumped when the meaning of a stored document changes.
 *
 * v2: the `data` block holds source data and `transform` blocks are a pipeline
 * that has not been applied to it yet.
 * v1 (no marker): `data` held the pipeline's *output* and the blocks were kept
 * beside it, so re-deriving from it would apply every step a second time.
 */
export const SCHEMA_VERSION = 2

interface SessionMeta {
  schema?: number
  savedAt?: string
  rawInput?: string
  sourceLabel?: string
  sourceFormat?: string
  decimalSeparator?: string
  columnTypes?: unknown
  sheetNumber?: string | null
  sheetId?: string
  // Legacy fields (ignored on load, not written on save)
  wizard?: unknown
}

// Legacy payload shape for migration
interface LegacySessionPayload {
  chartConfig: Parameters<ReturnType<typeof useChartConfig>['hydrate']>[0]
  dataTable?: { columns: string[], rows: string[][], rawInput: string }
  wizard?: unknown
  savedAt?: string
}

export interface SavedChartSummary {
  id: string
  title: string
  description: string
  chartType: string
  savedAt: string | null
  sceneCount: number
  rowCount: number
  allowDarkMode: boolean
  sheetNumber: string | null
  sheetId: string
}

const COLUMN_TYPES: ReadonlySet<unknown> = new Set<ColumnType>(['string', 'number', 'date'])

function isColumnTypes(stored: unknown, columnCount: number): stored is ColumnType[] {
  return Array.isArray(stored) && stored.length === columnCount && stored.every(type => COLUMN_TYPES.has(type))
}

const CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'

export function generateId(): string {
  let id = ''
  for (let i = 0; i < 11; i++) {
    id += CHARS[Math.floor(Math.random() * CHARS.length)]
  }
  return id
}

export function storageKey(id: string): string {
  return `blueprint-chart:${id}`
}

const slugOf = (key: string) => key.slice(storageKey('').length)

/** Single-segment slugs under the `blueprint-chart:` namespace that hold app
 *  state rather than charts. listSavedCharts() must skip these — otherwise the
 *  key is parsed as a phantom chart (e.g. `cloud-index` → an empty chart).
 *  `cloud-index` mirrors CLOUD_INDEX_KEY in cloudCharts.ts. */
const RESERVED_SLUGS = new Set([
  'cloud-index',
  slugOf(CUSTOM_PALETTES_KEY),
  slugOf(CATEGORY_COLORS_KEY),
  slugOf(EXPORT_PREVIEW_CONTEXT_KEY),
])

const isChartId = (id: string) => !id.includes(':') && !RESERVED_SLUGS.has(id)

export function metaKey(id: string): string {
  return `blueprint-chart:${id}:meta`
}

/** Read and parse the JSON meta sidecar for a chart id; {} if absent/corrupt. */
export function readLocalMeta(id: string): Record<string, unknown> {
  try {
    const meta = JSON.parse(localStorage.getItem(metaKey(id)) || '{}')
    return meta !== null && typeof meta === 'object' && !Array.isArray(meta) ? meta : {}
  }
  catch {
    return {}
  }
}

export interface DslSummary {
  title: string
  description: string
  chartType: string
  sceneCount: number
  rowCount: number
  allowDarkMode: boolean
}

/** Extract display metadata from a raw BPC DSL string. */
export function summarizeDsl(dsl: string): DslSummary {
  try {
    const { chartType, properties, scenes, data } = parse(dsl)
    const props = propertyMap(properties)
    return {
      title: String(props.get('title') ?? ''),
      description: String(props.get('description') ?? ''),
      chartType,
      sceneCount: scenes.length,
      rowCount: data?.entries.length ?? 0,
      allowDarkMode: toBool(props.get('allowDarkMode') ?? true),
    }
  }
  catch {
    return summarizeText(dsl)
  }
}

/** A chart that cannot be parsed must still be listed under its name. */
function summarizeText(dsl: string): DslSummary {
  const titleMatch = dsl.match(/title\s*=\s*"((?:[^"\\]|\\.)*)"/)
  const descMatch = dsl.match(/description\s*=\s*"((?:[^"\\]|\\.)*)"/)
  const typeMatch = dsl.match(/^chart\s+(\S+)/)
  const sceneMatches = dsl.match(/\bscene\s+"/g)
  const dataBlock = dsl.match(/data\s*\{([^}]*)\}/)
  const dataRows = dataBlock
    ? dataBlock[1].split('\n').filter(l => l.trim() && l.includes('=')).length
    : 0
  const darkModeMatch = dsl.match(/allowDarkMode\s*=\s*(true|false)/i)
  return {
    title: unescapeDslString(titleMatch?.[1] ?? ''),
    description: unescapeDslString(descMatch?.[1] ?? ''),
    chartType: typeMatch?.[1] ?? '',
    sceneCount: sceneMatches?.length ?? 0,
    rowCount: dataRows,
    allowDarkMode: darkModeMatch ? toBool(darkModeMatch[1]) : true,
  }
}

function parseLegacyPayload(raw: string): LegacySessionPayload | null {
  try {
    const payload = JSON.parse(raw)
    return payload?.chartConfig ? payload : null
  }
  catch {
    return null
  }
}

export const useChartSessionStore = defineStore('chartSession', () => {
  const sessionId = shallowRef('')
  const lastSavedAt = shallowRef<string | null>(null)
  const deletedElsewhere = shallowRef(false)
  /** The last id this tab actually wrote. Its key going missing means the
   *  chart was deleted elsewhere, not that the session is merely new. */
  const persistedId = shallowRef('')
  const sheetNumber = ref<string | null>(null)
  const sheetId = ref<string>('')

  let stopWatcher: (() => void) | null = null

  function stopAutoSave() {
    stopWatcher?.()
    stopWatcher = null
  }

  const chartConfig = useChartConfig()
  const dataTable = useDataTable()
  const transforms = useDataTransforms()
  const chartTypeOptions = useChartTypeOptions()
  const mapLayers = useMapLayers()
  const scenesComposable = useScenes()
  const parseOptions = useParseOptions()
  const { unparsedCode } = useUnparsedCode()

  function restoreDecimalSeparator(stored?: unknown) {
    parseOptions.setOption('decimalSeparator', readDecimalSeparator(stored))
  }

  function save() {
    if (!sessionId.value) {
      return
    }
    // Writing a chart this tab has already persisted, whose key is now gone,
    // would undo a delete the user confirmed as final in another tab.
    if (persistedId.value === sessionId.value && localStorage.getItem(storageKey(sessionId.value)) === null) {
      deletedElsewhere.value = true
      stopAutoSave()
      return
    }
    const isStored = localStorage.getItem(storageKey(sessionId.value)) !== null
    const { generateDsl } = useDslOutput()
    localStorage.setItem(storageKey(sessionId.value), generateDsl())

    // The stores are empty while the code has a syntax error, so they cannot describe its data.
    const keepsDataMeta = isStored && unparsedCode.value !== null
    const dataMeta: SessionMeta = keepsDataMeta
      ? readLocalMeta(sessionId.value)
      : { schema: SCHEMA_VERSION, columnTypes: dataTable.columnTypes.value }
    const now = new Date().toISOString()
    const meta: SessionMeta = {
      ...dataMeta,
      savedAt: now,
      sheetNumber: sheetNumber.value,
      sheetId: sheetId.value,
    }
    if (dataTable.sourceFormat.value === 'delimited' && dataTable.rawInput.value) {
      meta.rawInput = dataTable.rawInput.value
      meta.sourceLabel = dataTable.sourceLabel.value
      meta.sourceFormat = 'delimited'
      meta.decimalSeparator = parseOptions.decimalSeparator.value
    }
    localStorage.setItem(metaKey(sessionId.value), JSON.stringify(meta))
    lastSavedAt.value = now
    persistedId.value = sessionId.value
  }

  function load(id: string): boolean {
    const raw = localStorage.getItem(storageKey(id))
    if (!raw) {
      return false
    }
    try {
      const legacyPayload = parseLegacyPayload(raw)
      if (legacyPayload) {
        return loadLegacy(id, legacyPayload)
      }

      // Raw DSL string
      const { applyDsl } = useDslSync()
      const result = applyDsl(raw)
      if (!result.success) {
        return false
      }
      const chartType = chartConfig.chartType.value
      const ownOptions = chartTypeOptions.store[chartType]
      chartTypeOptions.hydrate({ [chartType]: ownOptions })

      // Load sidecar metadata. An unparseable sidecar reads as absent: the
      // chart itself is intact, and dropping it over one bad optional byte
      // makes it unopenable.
      const loadedMeta = readLocalMeta(id) as SessionMeta
      restoreDecimalSeparator(loadedMeta.decimalSeparator)

      // "1,950" is saved as 1950, which would read as a year.
      const columnCount = dataTable.columns.value.length
      if (isColumnTypes(loadedMeta.columnTypes, columnCount)) {
        dataTable.columnTypes.value = loadedMeta.columnTypes
      }

      if (loadedMeta.sourceFormat === 'delimited' && loadedMeta.rawInput) {
        dataTable.rawInput.value = loadedMeta.rawInput
        dataTable.sourceFormat.value = 'delimited'
        if (loadedMeta.sourceLabel) {
          dataTable.sourceLabel.value = loadedMeta.sourceLabel
        }
      }

      // Provenance, not content: a pre-v2 document's `data` block is the
      // pipeline's output, so its steps are already applied. Adopt the data as
      // it stands and drop the steps instead of re-deriving from an output; the
      // next save stamps it as v2. Scene transforms are untouched: they were
      // never baked into the data block.
      if (loadedMeta.schema !== SCHEMA_VERSION) {
        transforms.reset()
      }

      sessionId.value = id
      persistedId.value = id
      deletedElsewhere.value = false
      lastSavedAt.value = loadedMeta.savedAt ?? null
      sheetNumber.value = loadedMeta.sheetNumber ?? null
      sheetId.value = loadedMeta.sheetId ?? randomUUID()
      return true
    }
    catch {
      return false
    }
  }

  function loadLegacy(id: string, payload: LegacySessionPayload): boolean {
    try {
      unparsedCode.value = null
      chartTypeOptions.reset()
      chartConfig.hydrate(payload.chartConfig)
      mapLayers.forgetKeptLayers()
      if (payload.dataTable) {
        dataTable.hydrate(payload.dataTable)
      }
      restoreDecimalSeparator()
      sessionId.value = id
      sheetNumber.value = null
      sheetId.value = randomUUID()
      return true
    }
    catch {
      return false
    }
  }

  function resetAll() {
    deletedElsewhere.value = false
    persistedId.value = ''
    unparsedCode.value = null
    chartConfig.reset()
    mapLayers.reset()
    mapLayers.forgetKeptLayers()
    dataTable.reset()
    restoreDecimalSeparator()
    transforms.reset()
    chartTypeOptions.reset()
    scenesComposable.reset()
    sessionId.value = ''
  }

  function prepareNew() {
    resetAll()
    lastSavedAt.value = null
    sheetNumber.value = null
    sheetId.value = randomUUID()
  }

  function assignSheetNumber() {
    if (sheetNumber.value !== null) {
      return
    }
    const allKeys = Object.keys(localStorage).filter(k => k.startsWith('blueprint-chart:') && k.endsWith(':meta'))
    let max = 0
    for (const key of allKeys) {
      try {
        const meta = JSON.parse(localStorage.getItem(key) || '{}') as { sheetNumber?: string | null }
        if (meta.sheetNumber) {
          const n = parseInt(meta.sheetNumber, 10)
          if (Number.isFinite(n) && n > max) {
            max = n
          }
        }
      }
      catch { /* skip corrupt entries */ }
    }
    sheetNumber.value = String(max + 1).padStart(3, '0')
    save()
  }

  function createSession(): string {
    sessionId.value = generateId()
    save()
    startAutoSave()
    return sessionId.value
  }

  function newChart() {
    resetAll()
    sessionId.value = generateId()
    sheetNumber.value = null
    sheetId.value = randomUUID()
  }

  function loadSample(sample: ChartSample) {
    dataTable.rawInput.value = sample.tsvData
    const parsed = parseDelimited(sample.tsvData)
    dataTable.loadParsed(parsed)
    chartConfig.data.value = dataTable.serialize()

    const { applyDsl } = useDslSync()
    applyDsl(sample.dsl)
  }

  function loadChart(id: string): boolean {
    return load(id)
  }

  /**
   * Create a fresh session and populate it from a BPC DSL string.
   *
   * Validates the source via `parse()` before mutating any store state.
   * Returns the new sessionId on success, or `null` if the input is empty
   * or fails to parse — in which case no session is created.
   * A `source` replaces the BPC data as the stored pasted source.
   */
  function createFromDsl(dsl: string, source?: DatasetSource | null): string | null {
    if (!dsl) {
      return null
    }
    try {
      // Validate up-front so a parse failure leaves stores untouched.
      parse(dsl)
    }
    catch {
      return null
    }

    resetAll()
    const { applyDsl } = useDslSync()
    const result = applyDsl(dsl)
    if (!result.success) {
      // Defensive: applyDsl re-parses internally; if it fails here, roll back.
      resetAll()
      return null
    }

    if (source) {
      dataTable.rawInput.value = source.rawInput
      dataTable.sourceFormat.value = 'delimited'
      dataTable.sourceLabel.value = source.sourceLabel
      restoreDecimalSeparator(source.decimalSeparator)
    }

    sessionId.value = generateId()
    sheetNumber.value = null
    sheetId.value = randomUUID()
    save()
    startAutoSave()
    return sessionId.value
  }

  /** Create a session for code with a syntax error, so that it can be fixed in the code editor. */
  function createFromUnparsed(code: string): string {
    prepareNew()
    unparsedCode.value = code
    return createSession()
  }

  /** Open a saved chart whose code has a syntax error. */
  function loadUnparsed(id: string): boolean {
    if (!isChartId(id)) {
      return false
    }
    const raw = localStorage.getItem(storageKey(id))
    if (raw === null || parseLegacyPayload(raw)) {
      return false
    }
    prepareNew()
    const meta = readLocalMeta(id) as SessionMeta
    unparsedCode.value = raw
    sessionId.value = id
    persistedId.value = id
    lastSavedAt.value = meta.savedAt ?? null
    sheetNumber.value = meta.sheetNumber ?? null
    sheetId.value = meta.sheetId ?? randomUUID()
    return true
  }

  // A playback frame moves activeIndex and the scene-aware refs but leaves the saved DSL as is.
  function saveUnlessPlaybackFrame(sources: unknown[], previousSources: unknown[]) {
    const sceneChanged = sources.at(-1) !== previousSources.at(-1)
    if (scenesComposable.playing.value && sceneChanged) {
      return
    }
    // New data starts another chart in place of the code.
    if (dataTable.rows.value.length > 0) {
      unparsedCode.value = null
    }
    save()
  }

  function startAutoSave() {
    stopAutoSave()
    stopWatcher = watch(
      [
        chartConfig.chartType,
        chartConfig.title,
        chartConfig.description,
        chartConfig.altText,
        chartConfig.byline,
        chartConfig.note,
        chartConfig.source,
        chartConfig.sourceUrl,
        chartConfig.sort,
        chartConfig.data,
        chartConfig.selectedColumn,
        chartConfig.colorizes,
        chartConfig.highlights,
        chartConfig.areaFills,
        mapLayers.layers,
        chartConfig.overlays,
        chartConfig.annotations,
        chartConfig.seriesOverrides,
        chartConfig.layout,
        dataTable.columns,
        dataTable.rows,
        dataTable.rawInput,
        dataTable.columnTypes,
        transforms.steps,
        scenesComposable.scenes,
        () => chartTypeOptions.store,
        scenesComposable.activeIndex,
      ],
      saveUnlessPlaybackFrame,
      { deep: true, flush: 'post' },
    )
  }

  function listSavedCharts(): SavedChartSummary[] {
    const charts: SavedChartSummary[] = []
    const prefix = 'blueprint-chart:'
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key || !key.startsWith(prefix)) {
        continue
      }
      const id = key.slice(prefix.length)
      if (!isChartId(id)) {
        continue
      }
      const raw = localStorage.getItem(key)
      if (raw === null) {
        continue
      }
      try {
        if (parseLegacyPayload(raw)) {
          const payload = JSON.parse(raw)
          charts.push({
            id,
            title: payload.chartConfig.title || '',
            description: payload.chartConfig.description || '',
            chartType: payload.chartConfig.chartType || '',
            savedAt: payload.savedAt ?? null,
            sceneCount: payload.chartConfig.scenes?.length ?? 0,
            rowCount: payload.chartConfig.data
              ? (payload.chartConfig.data as string).split('\n').filter((l: string) => l.trim()).length - 1
              : 0,
            allowDarkMode: payload.chartConfig.allowDarkMode ?? true,
            sheetNumber: null,
            sheetId: '',
          })
          continue
        }

        // Raw DSL string — extract metadata with the shared summarizer.
        const summary = summarizeDsl(raw)
        const parsedMeta = readLocalMeta(id) as SessionMeta
        charts.push({
          id,
          title: summary.title,
          description: summary.description,
          chartType: summary.chartType,
          savedAt: parsedMeta.savedAt ?? null,
          sceneCount: summary.sceneCount,
          rowCount: summary.rowCount,
          allowDarkMode: summary.allowDarkMode,
          sheetNumber: parsedMeta.sheetNumber ?? null,
          sheetId: parsedMeta.sheetId ?? '',
        })
      }
      catch {
        // skip corrupt entries
      }
    }
    charts.sort((a, b) => {
      if (!a.savedAt && !b.savedAt) {
        return 0
      }
      if (!a.savedAt) {
        return 1
      }
      if (!b.savedAt) {
        return -1
      }
      return b.savedAt.localeCompare(a.savedAt)
    })
    return charts
  }

  function deleteChart(id: string) {
    localStorage.removeItem(storageKey(id))
    localStorage.removeItem(metaKey(id))
  }

  return {
    sessionId,
    lastSavedAt,
    deletedElsewhere,
    sheetNumber,
    sheetId,
    save,
    load,
    prepareNew,
    assignSheetNumber,
    createSession,
    newChart,
    loadSample,
    loadChart,
    createFromDsl,
    createFromUnparsed,
    loadUnparsed,
    startAutoSave,
    listSavedCharts,
    deleteChart,
  }
})

export function useChartSession() {
  const store = useChartSessionStore()
  const { sessionId, lastSavedAt, deletedElsewhere, sheetNumber, sheetId } = storeToRefs(store)
  return {
    sessionId,
    lastSavedAt,
    deletedElsewhere,
    sheetNumber,
    sheetId,
    save: store.save,
    load: store.load,
    prepareNew: store.prepareNew,
    assignSheetNumber: store.assignSheetNumber,
    createSession: store.createSession,
    newChart: store.newChart,
    loadSample: store.loadSample,
    loadChart: store.loadChart,
    createFromDsl: store.createFromDsl,
    createFromUnparsed: store.createFromUnparsed,
    loadUnparsed: store.loadUnparsed,
    startAutoSave: store.startAutoSave,
    listSavedCharts: store.listSavedCharts,
    deleteChart: store.deleteChart,
  }
}
