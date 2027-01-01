import { darkSchemeQuery } from '../charts/themes'
import { mapSources, type MapSources } from '../charts/types/map/asset-store'
import { propertyMap, toBool } from '../dsl/converter'
import { parse } from '../dsl/parser'
import type { ChartNode } from '../dsl/types'
import { ChartType } from '../enums'
import { CHART_CSS } from './chart-css'
import { ERROR_MESSAGE, RESIZE_MESSAGE, isErrorMessage, readResizeHeight } from './messages'
import { readPlaybackSettings } from './playback'
import { PLAYER_CSS } from './player-css'
import type { PlayerConfig, PlayerPosition, PlayerType } from './player'

// URL of the currently-executing runtime bundle, captured at module eval time
// (valid while the IIFE runs synchronously on the host page). Each generated
// iframe reloads this same bundle so it can render in its own realm.
const RUNTIME_URL = detectRuntimeUrl()

function detectRuntimeUrl(): string {
  try {
    if (typeof globalThis !== 'undefined') {
      // Explicit override: `document.currentScript` is null when the runtime
      // is loaded as an ES module (`<script type="module">`) or via dynamic
      // import(), so module-form consumers set this global to the URL of the
      // self-contained IIFE bundle each iframe should load.
      const override = (globalThis as { BLUEPRINT_CHART_RUNTIME_URL?: unknown }).BLUEPRINT_CHART_RUNTIME_URL
      if (typeof override === 'string' && override) {
        return override
      }
    }
    if (typeof document === 'undefined') {
      return ''
    }
    return (document.currentScript as HTMLScriptElement | null)?.src ?? ''
  }
  catch {
    return ''
  }
}

// Track the single message router so repeated init() calls don't accumulate
// `message` listeners on `window` (HMR, multi-script-tag pages, etc.).
const iframeHandlers = new Map<HTMLIFrameElement, (e: MessageEvent) => void>()
let rootMessageHandler: ((e: MessageEvent) => void) | null = null
const schemeUnsubscribers: Array<() => void> = []

function ensureRootMessageHandler(): void {
  if (rootMessageHandler) {
    return
  }
  rootMessageHandler = (e: MessageEvent) => {
    for (const [iframe, handler] of iframeHandlers) {
      if (e.source === iframe.contentWindow) {
        handler(e)
        return
      }
    }
  }
  window.addEventListener('message', rootMessageHandler)
}

export function initBlueprint(): void {
  ensureRootMessageHandler()
  const scripts = document.querySelectorAll<HTMLScriptElement>(
    'script[type="application/blueprint-chart"]',
  )
  scripts.forEach(processScript)
}

export function teardownBlueprint(): void {
  if (rootMessageHandler) {
    window.removeEventListener('message', rootMessageHandler)
    rootMessageHandler = null
  }
  iframeHandlers.clear()
  schemeUnsubscribers.splice(0).forEach(unsubscribe => unsubscribe())
}

/** From the closest `data-map-sources`, on the script tag or around it. */
function readMapSources(script: HTMLScriptElement): MapSources {
  const json = script.closest('[data-map-sources]')?.getAttribute('data-map-sources') ?? '{}'
  try {
    const overrides = JSON.parse(json)
    return { ...mapSources(), ...overrides }
  }
  catch (error) {
    console.warn('Blueprint Chart: data-map-sources is not valid JSON, so it is ignored.', error)
    return mapSources()
  }
}

function processScript(script: HTMLScriptElement): void {
  const dsl = script.textContent?.trim()
  if (!dsl) {
    return
  }

  const iframe = document.createElement('iframe')
  iframe.className = 'blueprint-chart-iframe'
  iframe.style.cssText = 'border: none; width: 100%; display: block;'
  iframe.setAttribute('sandbox', 'allow-scripts')
  iframe.setAttribute('title', 'Blueprint Chart')

  script.parentNode?.insertBefore(iframe, script)

  const sources = readMapSources(script)
  const hostTheme = script.closest('[data-bs-theme]')?.getAttribute('data-bs-theme')
  if (hostTheme === 'light' || hostTheme === 'dark') {
    iframe.srcdoc = buildSrcdoc(dsl, RUNTIME_URL, hostTheme, sources)
  }
  else {
    const query = darkSchemeQuery()
    const applyScheme = () => {
      const theme = query?.matches ? 'dark' : 'light'
      iframe.srcdoc = buildSrcdoc(dsl, RUNTIME_URL, theme, sources)
    }
    applyScheme()
    if (query) {
      query.addEventListener('change', applyScheme)
      schemeUnsubscribers.push(() => query.removeEventListener('change', applyScheme))
    }
  }

  const onMessage = (e: MessageEvent) => {
    const height = readResizeHeight(e.data)
    if (height !== null) {
      iframe.style.height = `${height}px`
      return
    }
    if (isErrorMessage(e.data)) {
      // The runtime failed to load or renderBpc threw. The host page owns the
      // surrounding UI, so surface the failure to the console rather than leave
      // a silently blank iframe with no diagnostic.
      console.warn('Blueprint Chart: could not render embed.', (e.data as { message?: unknown }).message)
    }
  }
  iframeHandlers.set(iframe, onMessage)
}

/**
 * CSS-variable overrides applied to the chart frame inside the iframe, so a
 * host can theme the chart chrome (background, text, axis, grid) to match its
 * own surface. Omit for the default light chrome. Data-mark colors come from
 * the chart's palette and are not affected.
 */
export type EmbedTheme = 'light' | 'dark'

const PLAYER_TYPES: readonly PlayerType[] = ['buttons', 'progress-bar', 'dot-stepper', 'minimal-arrows']
const PLAYER_POSITIONS: readonly PlayerPosition[] = ['left', 'center', 'right']

function pickChoice<T extends string>(value: unknown, choices: readonly T[], fallback: T): T {
  const match = choices.find(choice => choice === value)
  return match ?? fallback
}

interface EmbedSettings {
  allowDarkMode: boolean
  player: PlayerConfig | null
  hasMap: boolean
}

function readEmbedSettings(dsl: string): EmbedSettings {
  let ast
  try {
    ast = parse(dsl)
  }
  catch {
    // An unparsable chart renders its own error message; no player then.
    return { allowDarkMode: true, player: null, hasMap: false }
  }
  const properties = propertyMap(ast.properties)
  const allowDarkMode = toBool(properties.get('allowDarkMode') ?? true)
  const player = readPlayerConfig(ast, properties)
  const hasMap = drawsMap(ast)
  return { allowDarkMode, player, hasMap }
}

function drawsMap({ chartType, scenes }: ChartNode): boolean {
  const sceneTypes = scenes.map(({ properties }) => propertyMap(properties).get('type'))
  return [chartType, ...sceneTypes].includes(ChartType.Map)
}

function readPlayerConfig(ast: ChartNode, properties: ReturnType<typeof propertyMap>): PlayerConfig | null {
  const player = properties.get('player')
  if (!ast.scenes.length) {
    return null
  }
  const type = player === 'none' ? 'none' : pickChoice(player, PLAYER_TYPES, 'buttons')
  const position = pickChoice(properties.get('playerPosition'), PLAYER_POSITIONS, 'left')
  const settings = readPlaybackSettings(properties)
  return { type, position, total: ast.scenes.length + 1, ...settings }
}

/** The folder of an address, then any file name but the one of maps, which bundlers can hash. */
const RUNTIME_FILE = /^([^?#]*\/)?(?!lib\.maps\.iife)[^/?#]*(?=$|[?#])/

function scriptTag(url: string): string {
  const src = escapeAttr(url)
  return `<script src="${src}"></script>`
}

function runtimeTags(runtimeUrl: string, hasMap: boolean): string {
  const runtimeTag = scriptTag(runtimeUrl)
  const mapRuntimeUrl = runtimeUrl.replace(RUNTIME_FILE, '$1lib.maps.iife.js')
  if (!hasMap || mapRuntimeUrl === runtimeUrl) {
    return runtimeTag
  }
  // An older release and a renamed copy of the map file draw maps by themselves.
  const fallback = serializeForScript(runtimeTag)
  return [
    scriptTag(mapRuntimeUrl),
    `<script>window.BlueprintChart || document.write(${fallback});</script>`,
  ].join('\n')
}

export function buildSrcdoc(dsl: string, runtimeUrl: string, theme?: EmbedTheme, sources?: Partial<MapSources>): string {
  // The chart owns its theme colors (see CHART_CSS). We only flip the switch:
  // data-bs-theme="dark" activates the dark palette and, via the dark frame
  // background, the renderer's resolveBackgroundColor adapts data marks too.
  const { allowDarkMode, player, hasMap } = readEmbedSettings(dsl)
  const runtimeScriptTags = runtimeUrl ? runtimeTags(runtimeUrl, hasMap) : ''
  const isDark = theme === 'dark' && allowDarkMode
  const htmlOpenTag = isDark ? '<html data-bs-theme="dark">' : '<html>'

  const bootstrap = runtimeUrl
    ? [
        'var chart = document.getElementById("chart");',
        'function reportError(e) {',
        `  parent.postMessage({ type: "${ERROR_MESSAGE}", message: String(e) }, "*");`,
        '}',
        'var sceneIndex;',
        'var renderedWidth = document.body.clientWidth;',
        '// Constrained frames size the plot from the footer height measured in the',
        '// previous render\'s animation frame, so render again once the player is in.',
        'function rerenderConstrained() {',
        '  if (chart.querySelector(".bc-frame--constrained")) {',
        '    rerender();',
        '  }',
        '}',
        'function rerender() {',
        '  var options = { sceneIndex: sceneIndex };',
        '  try {',
        '    window.BlueprintChart.renderBpc(chart, __BPC_SRC__, options);',
        '  }',
        '  catch (e) {',
        '    reportError(e);',
        '  }',
        '}',
        'function followWidth() {',
        '  var width = document.body.clientWidth;',
        '  if (width === renderedWidth) {',
        '    return;',
        '  }',
        '  renderedWidth = width;',
        '  rerender();',
        '  requestAnimationFrame(rerenderConstrained);',
        '}',
        'new ResizeObserver(function () {',
        '  requestAnimationFrame(followWidth);',
        '}).observe(document.body);',
        'try {',
        // BLUEPRINT_CHART_RUNTIME_URL can point to an older runtime without this function.
        '  if (__BPC_MAP_SOURCES__ && window.BlueprintChart.configureMapSources) {',
        '    window.BlueprintChart.configureMapSources(__BPC_MAP_SOURCES__);',
        '  }',
        '  window.BlueprintChart.renderBpc(chart, __BPC_SRC__);',
        '  if (__BPC_PLAYER__) {',
        '    window.BlueprintChart.mountScenePlayer(chart, __BPC_PLAYER__, function (step) {',
        '      sceneIndex = step > 1 ? step - 2 : undefined;',
        '      window.BlueprintChart.renderBpc(chart, __BPC_SRC__, { sceneIndex: sceneIndex, transition: true });',
        '    });',
        '    requestAnimationFrame(rerenderConstrained);',
        '  }',
        '}',
        'catch (e) {',
        '  reportError(e);',
        '}',
      ]
    : [
        `parent.postMessage({ type: "${ERROR_MESSAGE}", message: "Blueprint Chart runtime URL unavailable" }, "*");`,
      ]

  return [
    '<!DOCTYPE html>',
    `${htmlOpenTag}<head>`,
    `<style>${CHART_CSS}</style>`,
    `<style>${PLAYER_CSS}</style>`,
    '</head><body>',
    '<div id="chart" class="blueprint-chart-container"></div>',
    runtimeScriptTags,
    '<script>',
    `var __BPC_SRC__ = ${serializeForScript(dsl)};`,
    // Safe unescaped: only enum values and a number.
    `var __BPC_PLAYER__ = ${JSON.stringify(player)};`,
    `var __BPC_MAP_SOURCES__ = ${serializeForScript(sources ?? null)};`,
    'function notifySize() {',
    // Not scrollHeight, which is never less than the height of the iframe.
    '  var box = document.documentElement.getBoundingClientRect();',
    '  var h = Math.ceil(box.height);',
    `  parent.postMessage({ type: "${RESIZE_MESSAGE}", height: h }, "*");`,
    '}',
    ...bootstrap,
    'notifySize();',
    'new ResizeObserver(notifySize).observe(document.body);',
    '</' + 'script>',
    '</body></html>',
  ].filter(Boolean).join('\n')
}

// Serialize a value as a safe JS literal for inlining into a <script>.
// JSON.stringify handles quoting/newlines; escaping `<` to < prevents a
// `</script>` (or `<!--`) sequence in the source from terminating the block.
function serializeForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

// Escape a URL for safe use inside a double-quoted HTML attribute.
function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}
