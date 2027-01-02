# API reference

Public surface of [`@blueprint-chart/lib`](https://www.npmjs.com/package/@blueprint-chart/lib). Every symbol on this page is exported from the package root.

::: info Source of truth
This page mirrors [`packages/lib/src/index.ts`](https://github.com/blueprint-chart/blueprint-chart/blob/main/packages/lib/src/index.ts). It will be progressively replaced by automatically-generated TypeDoc output; for now, treat the source file as canonical when a symbol is missing here.
:::

## Rendering a chart

The fastest path: one function returns a chart **handle**.

```ts
import { render } from '@blueprint-chart/lib'

const chart = await render(bpcSource, { theme: 'dark' })
```

### Node — write SVG and PNG to disk

```ts
import { render } from '@blueprint-chart/lib'
import { writeFile } from 'node:fs/promises'

const chart = await render(bpc)
await writeFile('chart.svg', await chart.toSvg())
await writeFile('chart.png', await chart.toPng({ width: 1200 }))
```

### Browser — mount and step scenes

```ts
const { mount, scene } = await render(bpc)
mount('#chart')   // element or selector
scene(2)          // advance to scene index 2
```

### The handle

`render(source, options?)` resolves to a `ChartHandle`. Its methods are **bound** — destructure them freely (`const { toSvg } = await render(bpc)`) — and `mount`/`scene` are **chainable** (`(await render(bpc)).scene(1).toSvg()`).

| Method | Browser | Node | Returns |
| --- | --- | --- | --- |
| `toSvg(opts?)` | ✅ | ✅ | `Promise<string>` |
| `toHtml(opts?)` | ✅ | ✅ | `Promise<string>` |
| `toPng(opts?)` | ❌ throws `PngBrowserUnsupportedError` | ✅ | `Promise<Uint8Array>` |
| `mount(target)` | ✅ | no-op (warns) | `ChartHandle` |
| `scene(n)` | ✅ | ✅ | `ChartHandle` |

`toHtml()` returns the `.bc-frame` outerHTML (the complete framed chart markup). When `frame: false` was passed to `render()`, it falls back to the bare chart SVG.

`RenderApiOptions`: `theme?`, `scene?` (initial scene), `width?`/`height?` (default `640×400`, used for headless output only), `frame?` (default `true`; `false` renders frameless). `OutputOptions` on `toSvg`/`toPng`: `width?`, `height?`.

### Node dependencies

PNG export and headless SVG in Node require optional native deps (`jsdom`, `@napi-rs/canvas`, `@resvg/resvg-js`), installed automatically as `optionalDependencies`. If a binary failed to install, the Node methods throw `MissingNodeRenderDepsError` naming what to reinstall. Browser bundles never include these.

> SVG produced headlessly carries inline data colors and renders fonts via bundled DejaVu during PNG rasterization. It does not inline the full `charts.scss` theme; opening the bare `.svg` outside an app with that stylesheet may lack some structural styling.

## Low-level surface

## Entrypoints

| Entrypoint | Purpose |
| --- | --- |
| `@blueprint-chart/lib` | The ESM API — types, parsing, rendering primitives, registry. |
| `@blueprint-chart/lib/dist/lib/lib.iife.js` | Standalone IIFE runtime that auto-renders `<script type="application/blueprint-chart">` tags. Exposed globally as `BlueprintChart`. |
| `@blueprint-chart/lib/dist/lib/lib.maps.iife.js` | The same runtime with maps. The frame of a chart with a map loads it from the folder of `lib.iife.js`. Load it yourself to draw maps with `BlueprintChart.renderBpc`. |
| `@blueprint-chart/lib/embed-runtime.js` | Alias of `lib.maps.iife.js`, for bundlers that rename files. |
| `@blueprint-chart/lib/charts.scss` | Base SCSS for chart styling — import once at the app level. |

## Enums

Authoritative list of enum exports (from `./enums`):

`ChartType` · `AxisDirection` · `ScaleType` · `GridStyle` · `LabelPosition` · `LabelRotation` · `TickPosition` · `FrameSizing` · `CompassDirection` · `AnnotationLineStyle` · `StrokeStyle` · `AnnotationKind` · `RangeAnchor` · `Orientation` · `SymbolShape` · `SymbolShowOn` · `SymbolStyle` · `SortDirection` · `SortMode` · `LegendPosition` · `Anchor` · `ValueLabelPosition` · `CrosshairDirection` · `CrosshairStyle` · `StackMode` · `LineStyle` · `ChartOptionType` · `DirectLabelMode` · `Interpolation` · `DslNodeType`

## Types

### Chart data and options

`ChartData` · `ChartOptions` · `ChartRenderer` · `ChartOptionDef` · `ChartTypeOptions` · `ChartTypeOptionKey` · `Margin`

### Visual configuration

`ColorizeConfig` · `HighlightConfig` · `AxisOptions` · `FrameOptions` · `AreaFillConfig` · `LayerConfig` · `LineSymbolConfig` · `SeriesOverride`

### Annotations

`AnnotationConfig` · `PointAnnotationConfig` · `RangeAnnotationConfig` · `FreeAnnotationConfig` · `AnnotationLineConfig`

## Rendering primitives

```ts
import {
  createFrame,
  createCanvas,
  renderVerticalAxis,
  renderHorizontalAxis,
  renderLegend,
} from '@blueprint-chart/lib'
```

| Symbol | Purpose |
| --- | --- |
| `createFrame(container, options?)` | Set up the chart's outer frame (title, description, source, axis labels, note) inside `container`. Pass `null` for frameless. Returns `FrameElements`. |
| `createCanvas(body, margin?)` | Set up the inner drawing surface inside `body` (the frame body element). Returns `CanvasElements`. |
| `renderVerticalAxis(...)` / `renderHorizontalAxis(...)` | Draw axes with grid lines, ticks, and labels. |
| `renderLegend(...)` | Draw a chart legend (position + interactivity). |

## Chart-type registry

```ts
import {
  registerChart,
  getChart,
  getChartOptions,
  listCharts,
} from '@blueprint-chart/lib'
```

Charts register themselves with the registry at import time. `getChart(type)` returns the renderer; `listCharts()` enumerates every registered type.

## Helpers

### Data and option helpers

`parseData` · `buildChartOptions` · `getChartTypeDefaults` · `resolveChartTypeOptions` · `resolveBarGapPadding` · `DEFAULT_BAR_GAP`

### Palettes

`resolvePalette` · `listPalettes` · type `PaletteEntry`

### Series

`resolveSeriesColor` · `resolveSeriesInterpolation` · `isSeriesHidden`

### Color and accessibility

`resolveBackgroundColor` · `adjustColorsForBackground` · `wcagContrastRatio` · `wcagLevel`

`getCvdFilterId` · `createCvdSvgFilter` · `simulateCvdColor` · `checkCvdColors` · types `CvdType` · `CvdIssue`

### Motion

`getTransitionDuration` · `snapshotForFadeOut` · `commitFadeOut` · `fadeIn` · `getCachedChart`

## DSL

### Parsing and serialization

```ts
import { parse, serialize, compactSerialize } from '@blueprint-chart/lib'
```

| Symbol | Behaviour |
| --- | --- |
| `parse(source)` | BPC text → AST. Throws on syntax errors. |
| `serialize(ast)` | AST → BPC text (formatted). |
| `compactSerialize(ast)` | AST → BPC text (whitespace-minimized). |

### Parse, modify, serialize

A typical pipeline reads a BPC source, mutates the AST in-place, then writes it back. Bundled samples make convenient inputs:

```ts
import { parse, serialize, samples } from '@blueprint-chart/lib'

// Pull the Bitcoin price sample shipped with the lib.
const bitcoin = samples.find(s => s.id === 'bitcoin-price')!

// Parse the verbatim BPC source into an AST.
const ast = parse(bitcoin.dsl)

// Mutate: retitle the chart and bump the latest data point.
const title = ast.properties.find(p => p.key === 'title')
if (title) {
  title.value = 'Bitcoin closed 2024 at a record high'
}

const latest = ast.data?.entries.find(e => e.key === '2024')
if (latest) {
  latest.value = 95000
}

// Serialize back to BPC text — round-trip safe.
const updated = serialize(ast)
console.log(updated)
```

The `parse → mutate → serialize` cycle is **round-trip safe**: re-parsing the output yields a structurally equal AST. Use `compactSerialize(ast)` instead of `serialize(ast)` when emitting BPC for embedding in HTML attributes or one-line URLs.

### Validation

`validateChart` finds the values that a chart would ignore or replace without a word, such as an unknown chart type or a number out of range. It reads the AST, so syntax errors come from `parse` first.

```ts
function validateChart(ast: ChartNode): ValidationResult

interface ValidationResult {
  /** True when there are no errors. Warnings do not count. */
  valid: boolean
  errors: ValidationIssue[]
  warnings: ValidationIssue[]
}

interface ValidationIssue {
  /** Stable name of the problem, such as `unknown-chart-type`. */
  code: string
  /** Where it is in the chart, such as `chartType`. */
  path: string
  message: string
  /** The nearest known value, if there is one. */
  suggestion?: string
  /** Line in the source, counted from 1, when it is known. */
  line?: number
}
```

```ts
import { parse, validateChart } from '@blueprint-chart/lib'

const ast = parse(source)
const { valid, errors } = validateChart(ast)
if (!valid) {
  errors.forEach(({ line, message }) => console.error(line, message))
}
```

### Converters

`propertyMap` · `extractChartTypeOptions` · `dataEntriesToString` · `extractSceneOverrides` · `convertColorizes` · `convertHighlights` · `convertAreaFills` · `convertLayers` · `convertAnnotations` · `convertSeriesOverrides`

### AST node types

`ChartNode` · `DataNode` · `PropertyNode` · `SeriesNode` · `SceneNode` · `TransformNode` · `ColorizeNode` · `HighlightNode` · `AreaFillNode` · `LayerNode` · `AnnotationNode` · `PointAnnotationNode` · `RangeAnnotationNode` · `FreeAnnotationNode` · `AnnotationVisibilityNode`

See [the DSL spec](/reference/dsl/) for the corresponding source-level grammar.

## Maps

A map renders with [`render()`](#rendering-a-chart), like any other chart. The functions below are for pages that host the map files, follow the reader, or build tools around maps. For a walkthrough, see [Maps in your site](/guide/maps).

### Sources

```ts
function configureMapSources(overrides: Partial<MapSources>): void

interface MapSources {
  /** Folder of the geometry files, with a final slash. */
  assetBase: string
  /** Hosted geographies. `{iso3}` and `{level}` are replaced. */
  catalogTemplate: string
  tileJsonUrl: string
  /** Who to credit for the tiles of `tileJsonUrl`. */
  tileAttribution: string
  /** Elevation tiles. `{z}`, `{x}` and `{y}` are replaced. */
  reliefTemplate: string
  /** Who to credit for the tiles of `reliefTemplate`. */
  reliefAttribution: string
}
```

Call it once, before the first render. Keys you leave out keep their value. See [Host them yourself](/guide/maps#host-them-yourself) for the formats.

### Basemaps

```ts
const CORE_BASEMAPS: BasemapEntry[]

function findBasemapEntry(id: string): BasemapEntry | undefined
function loadBasemap(id: string): Promise<Basemap>

interface BasemapEntry {
  id: string
  label: string
  /** File name in `assetBase`, or a full address. */
  file: string
  defaultProjection: 'equal-earth' | 'natural-earth' | 'mercator' | 'albers-usa' | 'conic-conformal' | 'conic-equal-area' | 'orthographic'
  /** What data labels can be matched with. */
  keys: MatchKey[]
  attribution: string
  /** True for tile grids, which have no longitudes and latitudes. */
  planar?: boolean
}

interface Basemap {
  entry: BasemapEntry
  /** GeoJSON features. Their properties hold `id`, `name` and codes such as `iso3`. */
  features: GeoJSON.Feature[]
}

type MatchKey = 'name' | 'iso2' | 'iso3' | 'fips' | 'nuts'
```

`CORE_BASEMAPS` lists the basemaps that come with the package. The two functions also take the id of a hosted geography, such as `gb:FRA-ADM1`, and `none`. `loadBasemap` rejects when the id is unknown or the file cannot be loaded.

### Hosted geographies

```ts
function loadCatalog(): Promise<CatalogEntry[]>
function searchCatalog(entries: CatalogEntry[], query: string, limit?: number): CatalogEntry[]

interface CatalogEntry {
  /** To use as `basemap`, such as `gb:FRA-ADM1`. */
  id: string
  label: string
  country: string
  iso3: string
  level: 0 | 1 | 2
}
```

`searchCatalog` returns 20 entries at most, unless you set `limit`.

### Region matching

```ts
function matchRegions(labels: string[], features: Basemap['features'], key?: MatchKey | 'auto'): MatchResult
function suggestRegions(label: string, features: Basemap['features'], key: MatchKey, limit?: number): RegionSuggestion[]

interface MatchResult {
  /** The key used, once `auto` is resolved. */
  key: MatchKey
  /** One region per label, in the same order. */
  rows: (Basemap['features'][number] | undefined)[]
  /** Region id to index of the label. */
  rowByRegion: Map<string, number>
  /** Labels with no region, or with several to choose from. */
  unmatched: string[]
  /** Labels matched despite a different spelling. */
  fuzzy: { label: string, region: string }[]
  /** Labels of a region that another label already took. */
  duplicates: string[]
}

interface RegionSuggestion {
  id: string
  name: string
  /** What the label must be to match this region. */
  value: string
}
```

Use them to check data before you publish it:

```ts
import { loadBasemap, matchRegions, suggestRegions } from '@blueprint-chart/lib'

const { features } = await loadBasemap('world-countries')
const { key, unmatched } = matchRegions(['Mali', 'Nigr'], features)
unmatched.forEach(label => console.log(label, suggestRegions(label, features, key)))
```

`key` is `auto` by default: it picks the key that matches the most labels. `suggestRegions` returns the regions with a close name or code, nearest first, and none when nothing is close. It returns 5 at most, unless you set `limit`.

### Basemap suggestion

```ts
function suggestBasemap(labels: string[]): Promise<BasemapSuggestion | undefined>

interface BasemapSuggestion {
  entry: BasemapEntry
  /** How many labels match one of its regions exactly. */
  matched: number
}
```

`suggestBasemap` finds the basemap of `CORE_BASEMAPS` that matches the most labels, tile grids left out. It returns `undefined` when none matches more than half of them, or when the labels are short enough to match by chance, such as "No", "In" or ranks. Labels of up to three characters and numbers of four digits need at least three matches and 90% of the labels. A label that comes back counts once. It loads the basemaps one by one until one matches every label, and skips those that cannot be loaded.

### Uploaded geometry

```ts
function importGeometry(text: string, options?: { maxBytes?: number, nameProperty?: string }): ImportedGeometry

interface ImportedGeometry {
  /** Text for the `topojson` key of a `geometry` block. */
  topojson: string
  featureCount: number
  kind: 'polygons' | 'lines' | 'points' | 'mixed'
  /** Property of the file that names the regions. */
  nameProperty?: string
  bytes: number
  /** What was left out or simplified, in plain words. */
  warnings: string[]
}

class GeometryImportError extends Error {}
```

`importGeometry` reads GeoJSON or TopoJSON text and simplifies it to fit in `maxBytes` (200,000 by default). It throws a `GeometryImportError` when it cannot.

### Reader view

```ts
const MAP_VIEW_EVENT = 'bc:mapview'

function getReaderView(container: HTMLElement): ReaderView | undefined
function setReaderView(container: HTMLElement, view: ReaderView | undefined): void
function mapLonLatAt(container: HTMLElement, clientX: number, clientY: number): [number, number] | undefined

interface ReaderView {
  /** Longitude, then latitude. */
  center: [number, number]
  zoom: number
}

interface MapViewDetail extends ReaderView {
  source: 'reader' | 'reset'
}
```

`container` is the element the chart is mounted on, not one inside it.

- **`MAP_VIEW_EVENT`** is sent from the container each time the view changes. Its `detail` is a `MapViewDetail`.
- **`getReaderView`** returns `undefined` until the reader moves the map.
- **`setReaderView`** moves a map that has `interactive = true`, and does nothing on others. Pass `undefined` to go back to the view of the chart.
- **`mapLonLatAt`** gives the place under a point of the window, such as the `clientX` and `clientY` of a click. It returns `undefined` outside the map, over its inset, on tile grids, and during a scene change that moves the map.

### Retry

```ts
const MAP_RETRY_EVENT = 'bc:mapretry'

function retryMap(container: HTMLElement): void
```

- **`retryMap`** asks again for the map files that failed to load, then draws the last map of `container` again.
- **`MAP_RETRY_EVENT`** is sent from the container each time this happens, including with the "Try again" button of the map.

### Marker icons

```ts
function listMarkerIcons(): string[]
```

The names that the `icon` key of a [marker](/reference/dsl/maps#marker) accepts.

### Internal

The editor needs these exports. They are not part of the public API and can change in any release, so do not build on them.

| Symbol | Purpose |
| --- | --- |
| `readMapConfig` | Reads the options of a map, with their defaults. |
| `DEFAULT_BASEMAP` | Basemap of a map that names none. |
| `ZOOM_RANGE` | Lowest and highest `zoom` a chart can set. |
| `parseInRange` | Reads a number, if it is in a range. |
| `parseLonLat` | Reads a "longitude, latitude" text. |
| `columnValues` | Reads a data column by name. |
| `matchRows` | Matches the data of a chart to its basemap. |
| `leftOffLabels` | Reads the labels in the `leaveOff` option. |
| `addLeftOff` | Adds a row to the `leaveOff` option. |
| `withoutLeftOff` | The data without the rows in the `leaveOff` option. |
| `hasSharedScale` | Tells if the regions keep one color scale in every scene. |
| `loadRowNotices` | What a map says about the data rows it leaves out. |
| `geometryName` | Name of the block that `basemap = "geometry:name"` refers to. |
| `inlineBasemap` | Basemap made from a `geometry` block. |
| `geometryFeatures` | Reads the shapes of a `geometry` block. |
| `MARKER_ICONS` | Outlines of the marker icons. |
| `LAYER_KINDS` | Names of the layer blocks. |
| `LayerKind` | Type of one of these names. |
| `LAYER_KEYS` | Keys that each layer block accepts. |
| `settleAssets` | Waits for the files a drawn chart needs. The exports of `render()` already do. |

## Samples

```ts
import { samples, type ChartSample } from '@blueprint-chart/lib'
```

`samples` is a curated set of BPC sources used by the editor's sample gallery. Each entry includes title, description, and source — the underlying `.bpc` files live in [`packages/lib/src/samples/`](https://github.com/blueprint-chart/blueprint-chart/tree/main/packages/lib/src/samples).

```ts
import { samples, parse } from '@blueprint-chart/lib'

// Discover everything bundled and filter by chart type.
const lineSamples = samples.filter(s => s.chartType === 'line')

// Each sample carries its raw BPC source on `.dsl`.
const ast = parse(lineSamples[0].dsl)
```

Each `ChartSample` exposes:

| Field | Type | Description |
| --- | --- | --- |
| `id` | `string` | Stable identifier matching the source filename (e.g. `bitcoin-price`). |
| `title` | `string` | The chart's `title` property, extracted at build time. |
| `description` | `string` | The chart's `description` property. |
| `chartType` | `string` | The DSL chart type (`line`, `bar-vertical`, `area-stacked`, …). |
| `tsvData` | `string` | Data block flattened to tab-separated values for paste-in flows. |
| `serializedData` | `string` | Data block re-emitted as BPC `data { … }` lines. |
| `dsl` | `string` | The verbatim `.bpc` source. |

## Runtime entrypoint

```ts
// Available only from the IIFE bundle (auto-initialized) or:
import { initBlueprint, createSceneController, createStepController } from '@blueprint-chart/lib/runtime'
import type { SceneDefinition, SceneController, StepDefinition, StepController } from '@blueprint-chart/lib/runtime'
```

| Symbol | Purpose |
| --- | --- |
| `initBlueprint()` | Find every `<script type="application/blueprint-chart">` on the page and replace it with a rendered chart iframe. |
| `createSceneController(...)` | Imperative API for stepping through a chart's scenes programmatically. |
| `createStepController(...)` | Lower-level step-based controller (aliased scene API). |

### End-to-end example

Drop a BPC source into the page inside a typed `<script>` tag, then call `initBlueprint()` once. Each script tag is replaced with a sandboxed iframe that renders the chart and posts back its measured height:

```html
<script type="application/blueprint-chart">
  chart line {
    title = "Bitcoin surged past $90,000 in 2024"
    description = "USD, year-end closing price"
    source = "CoinGecko"
    colors = "#f7931a"
    lineSymbols = true
    lineSymbolShape = "diamond"
    verticalNumberFormat = ",.0f"

    annotation "2021" {
      text = "All-time high cycle"
      textOffsetY = -12
      showArrow = true
    }

    data {
      "2016" = 963
      "2017" = 13880
      "2018" = 3742
      "2019" = 7194
      "2020" = 28949
      "2021" = 46306
      "2022" = 16547
      "2023" = 42258
      "2024" = 93429
    }
  }
</script>

<script type="module">
  // Each chart renders inside a sandboxed iframe that reloads the standalone
  // runtime bundle. In the IIFE form that URL is detected automatically; in the
  // module form `document.currentScript` is null, so point the runtime at the
  // IIFE bundle explicitly before calling initBlueprint().
  globalThis.BLUEPRINT_CHART_RUNTIME_URL = 'https://unpkg.com/@blueprint-chart/lib/dist/lib/lib.iife.js'
  import { initBlueprint } from '@blueprint-chart/lib/runtime'
  initBlueprint()
</script>
```

::: info BPC source from `packages/lib/src/samples/bitcoin-price.bpc`
The IIFE bundle (`@blueprint-chart/lib/dist/lib/lib.iife.js`) calls `initBlueprint()` for you on `DOMContentLoaded`. Import the module form when you want to control timing or re-initialize after DOM updates; set `globalThis.BLUEPRINT_CHART_RUNTIME_URL` to the IIFE bundle URL so each generated iframe can load the runtime.
:::

## Versioning

The lib follows semver:

- **Patch** — bug fixes, internal refactors, doc updates.
- **Minor** — additive API surface, backward-compatible grammar growth.
- **Major** — breaking changes (rare). The DSL grammar version tracks `MAJOR.MINOR` of the lib.

See [`RELEASING.md`](https://github.com/blueprint-chart/blueprint-chart/blob/main/RELEASING.md) for the release process.
