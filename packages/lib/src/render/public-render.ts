import { parse } from '../dsl/parser'
import { astToDefinition } from './ast-to-definition'
import { createDomBackend } from './backends/dom-backend'
import type { RenderBackend } from './backends/types'
import type { ChartOptions, FrameOptions } from '../charts/types'
import type { MapContainer } from '../charts/types/map/a11y'
import { mapSources } from '../charts/types/map/asset-store'
import { creditFrame } from '../charts/types/map/attribution'
import { readMapConfig } from '../charts/types/map/config'
import type { ChartDefinition, ResolvedChartState } from './types'
import { ChartParseError } from './errors'
import { resolveScene } from './resolve-scene'
import { layoutFrameSvg, buildFrameSvg, resolveFrameTheme, themeColor, type FrameSvgLayout } from './frame-svg'
import { inlineThemeColors, removeForbiddenCharacters, stabilizeIds } from './standalone-svg'
import { buildChartAccessibility } from './chart-a11y'
import { darkSchemeQuery } from '../charts/themes'

export interface RenderApiOptions {
  theme?: string
  scene?: number
  width?: number
  height?: number
  frame?: boolean
}

export interface OutputOptions {
  width?: number
  height?: number
}

export interface ChartHandle {
  toSvg: (opts?: OutputOptions) => Promise<string>
  toHtml: (opts?: OutputOptions) => Promise<string>
  toPng: (opts?: OutputOptions) => Promise<Uint8Array>
  mount: (target: HTMLElement | string) => ChartHandle
  scene: (index: number) => ChartHandle
}

const DEFAULT_WIDTH = 640
const DEFAULT_HEIGHT = 400
const MAX_RENDER_PASSES = 5

/** The plot of an SVG export is frameless, so the map cannot credit its sources itself. */
function exportFrame({ chartType, frame, options, layers }: ResolvedChartState): FrameOptions | null | undefined {
  if (chartType !== 'map') {
    return frame
  }
  const mapOptions = { ...options, layers } as ChartOptions
  const config = readMapConfig(mapOptions)
  return creditFrame(frame, config)
}

function toStandalone(svg: string, theme?: string): string {
  const valid = removeForbiddenCharacters(svg)
  const themed = inlineThemeColors(valid, variable => themeColor(variable, theme))
  return stabilizeIds(themed)
}

function hasDom(): boolean {
  return typeof document !== 'undefined' && typeof document.createElement === 'function'
}

/** Internal; exported for tests. Picks the DOM backend in a browser-like env,
 *  else dynamically loads the Node backend via the conditional subpath export. */
export async function selectBackend(): Promise<RenderBackend> {
  if (hasDom()) {
    return createDomBackend()
  }
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore – no type declarations for conditional subpath export; resolved at runtime
  const mod = await import('@blueprint-chart/lib/internal/node-backend') as { createNodeBackend: () => RenderBackend }
  return mod.createNodeBackend()
}

export async function render(source: string, options: RenderApiOptions = {}): Promise<ChartHandle> {
  let definition: ChartDefinition
  try {
    definition = astToDefinition(parse(source))
  }
  catch (e) {
    throw new ChartParseError(e instanceof Error ? e.message : String(e), { cause: e })
  }

  const backend = await selectBackend()
  const frame = options.frame ?? true
  const state = {
    sceneIndex: options.scene,
    width: options.width ?? DEFAULT_WIDTH,
    height: options.height ?? DEFAULT_HEIGHT,
  }

  /** The theme is a stylesheet class in a browser, and no stylesheet is loaded
   *  headlessly, so paint the resolved surface onto the container: the
   *  renderers read it back through resolveBackgroundColor and --bc-text-color. */
  function applyThemeSurface(container: HTMLElement, theme?: string) {
    const { background, color } = resolveFrameTheme(theme)
    container.style.backgroundColor = background
    container.style.setProperty('--bc-text-color', color)
    for (const variable of ['--bc-map-no-data', '--bc-map-halo']) {
      const mapColor = themeColor(variable, theme)
      if (mapColor) {
        container.style.setProperty(variable, mapColor)
      }
    }
  }

  const requestedTheme = options.theme === 'auto' ? undefined : options.theme
  const schemeQuery = requestedTheme ? null : darkSchemeQuery()

  function resolveTheme(sceneTheme?: string): string | undefined {
    return requestedTheme ?? sceneTheme ?? (schemeQuery?.matches ? 'dark' : undefined)
  }

  function renderInto(container: HTMLElement, thumbnail: boolean, sceneIndex: number | undefined) {
    backend.renderToContainer(container, definition, {
      sceneIndex,
      thumbnail,
      theme: resolveTheme(resolveScene(definition, sceneIndex).theme),
      mapSources: mapSources(),
    })
  }

  /** Renders again as long as the last pass was waiting for assets, so an export never shows a loading state. */
  async function renderSettled(container: HTMLElement, thumbnail: boolean, sceneIndex: number | undefined): Promise<void> {
    for (let pass = 0; pass < MAX_RENDER_PASSES; pass++) {
      renderInto(container, thumbnail, sceneIndex)
      const wasPending = await backend.settleContainer(container)
      if (!wasPending) {
        return
      }
    }
  }

  const mountedScenes = new Map<HTMLElement, number | undefined>()
  function onSchemeChange() {
    mountedScenes.forEach((sceneIndex, el) => {
      if (el.isConnected) {
        renderInto(el, !frame, sceneIndex)
      }
      else {
        mountedScenes.delete(el)
      }
    })
    if (!mountedScenes.size) {
      schemeQuery?.removeEventListener('change', onSchemeChange)
    }
  }

  /** Renders the plot into a frame laid out as SVG, so the chrome survives a
   *  bare-SVG export and rasterization. `frame: false` keeps the bare plot. */
  async function composeSvg(opts: OutputOptions): Promise<string> {
    const width = opts.width ?? state.width
    const height = opts.height ?? state.height
    const { sceneIndex } = state
    const scene = resolveScene(definition, sceneIndex)
    const theme = resolveTheme(scene.theme)
    if (!frame) {
      const { container, cleanup } = backend.createContainer(width, height)
      try {
        applyThemeSurface(container, theme)
        await renderSettled(container, true, sceneIndex)
        return toStandalone(backend.serializeSvg(container), theme)
      }
      finally {
        cleanup()
      }
    }
    const chartFrame = exportFrame(scene)
    const layout = layoutFrameSvg({ width, height, frame: chartFrame, theme })
    /** The plot keeps its size, or it could show something else than what it credits. */
    const creditPlot = (mapCredit: string | undefined): FrameSvgLayout => {
      if (!chartFrame || mapCredit === undefined) {
        return layout
      }
      const { blocks } = layoutFrameSvg({ width, height, frame: { ...chartFrame, mapCredit }, theme })
      return { ...layout, blocks }
    }
    const { container, cleanup } = backend.createContainer(layout.plot.width, layout.plot.height)
    try {
      applyThemeSurface(container, theme)
      await renderSettled(container, true, sceneIndex)
      const { bcMapParts, bcMapCredit } = container as MapContainer
      const a11y = buildChartAccessibility(scene.chartType, scene.frame, scene.data, scene.overlays, scene.options.stackMode, bcMapParts)
      const svg = buildFrameSvg(creditPlot(bcMapCredit), backend.serializeSvg(container), a11y)
      return toStandalone(svg, theme)
    }
    finally {
      cleanup()
    }
  }

  const handle: ChartHandle = {
    async toSvg(opts: OutputOptions = {}): Promise<string> {
      return composeSvg(opts)
    },
    async toHtml(opts: OutputOptions = {}): Promise<string> {
      const { container, cleanup } = backend.createContainer(opts.width ?? state.width, opts.height ?? state.height)
      try {
        await renderSettled(container, !frame, state.sceneIndex)
        return backend.serializeFrame(container)
      }
      finally {
        cleanup()
      }
    },
    async toPng(opts: OutputOptions = {}): Promise<Uint8Array> {
      const svg = await composeSvg(opts)
      return backend.rasterizePng(svg, { width: opts.width ?? state.width, height: opts.height ?? state.height })
    },
    mount(target: HTMLElement | string): ChartHandle {
      if (backend.kind !== 'dom') {
        console.warn('Blueprint Chart: mount() is a no-op outside a browser environment.')
        return handle
      }
      const el = typeof target === 'string' ? document.querySelector(target) : target
      if (!el) {
        throw new Error(`Blueprint Chart: mount target "${String(target)}" not found`)
      }
      renderInto(el as HTMLElement, !frame, state.sceneIndex)
      if (schemeQuery && !mountedScenes.size) {
        schemeQuery.addEventListener('change', onSchemeChange)
      }
      mountedScenes.set(el as HTMLElement, state.sceneIndex)
      return handle
    },
    scene(index: number): ChartHandle {
      state.sceneIndex = index
      return handle
    },
  }
  return handle
}
