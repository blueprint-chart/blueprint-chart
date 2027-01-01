import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { configureMapSources, mapSources, type MapSources } from '../charts/types/map/asset-store'
import { initBlueprint, teardownBlueprint, buildSrcdoc } from './runtime'
import { PLAYER_CSS } from './player-css'

describe('initBlueprint', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    teardownBlueprint()
  })

  afterEach(() => {
    teardownBlueprint()
  })

  it('finds and processes blueprint script tags', () => {
    document.body.innerHTML = `
      <script type="application/blueprint-chart">chart bar { data { "A" = 10 } }</script>
    `
    initBlueprint()

    const iframe = document.querySelector('.blueprint-chart-iframe')
    expect(iframe).not.toBeNull()
    expect(iframe?.tagName).toBe('IFRAME')
  })

  it('creates iframe as a sibling before the script tag', () => {
    document.body.innerHTML = `
      <div id="wrapper">
        <script type="application/blueprint-chart">chart bar { data { "A" = 10 } }</script>
      </div>
    `
    initBlueprint()

    const wrapper = document.getElementById('wrapper')!
    const children = Array.from(wrapper.children)
    expect(children[0].className).toBe('blueprint-chart-iframe')
    expect(children[1].tagName).toBe('SCRIPT')
  })

  it('skips empty script tags', () => {
    document.body.innerHTML = `
      <script type="application/blueprint-chart"></script>
      <script type="application/blueprint-chart">   </script>
    `
    initBlueprint()

    const iframes = document.querySelectorAll('.blueprint-chart-iframe')
    expect(iframes.length).toBe(0)
  })

  it('ignores non-blueprint script tags', () => {
    document.body.innerHTML = `
      <script type="text/javascript">console.log("hello")</script>
      <script type="application/blueprint-chart">chart bar { data { "A" = 10 } }</script>
    `
    initBlueprint()

    const iframes = document.querySelectorAll('.blueprint-chart-iframe')
    expect(iframes.length).toBe(1)
  })

  it('processes multiple script tags', () => {
    document.body.innerHTML = `
      <script type="application/blueprint-chart">chart bar { data { "A" = 10 } }</script>
      <script type="application/blueprint-chart">chart line { data { "B" = 20 } }</script>
    `
    initBlueprint()

    const iframes = document.querySelectorAll('.blueprint-chart-iframe')
    expect(iframes.length).toBe(2)
  })

  it('sets srcdoc that loads the runtime and renders the DSL', () => {
    // Exercise buildSrcdoc directly with a real runtime URL: initBlueprint()
    // relies on document.currentScript, which jsdom never populates, so it
    // cannot be used here to test the "runtime URL known" path.
    const srcdoc = buildSrcdoc(
      'chart bar { data { "A" = 10 } }',
      'https://example.com/blueprint-runtime.js',
    )
    // Runtime bundle is loaded INSIDE the iframe via a script tag.
    expect(srcdoc).toContain('<script src=')
    // The bootstrap calls the global renderer on the inlined source.
    expect(srcdoc).toContain('BlueprintChart.renderBpc')
    // The DSL is present (as a JS string literal).
    expect(srcdoc).toContain('chart bar')
    // The target container is present.
    expect(srcdoc).toContain('blueprint-chart-container')
  })

  describe('scene player', () => {
    const SRC = 'chart bar { data { "A" = 10 } scene "One" { title = "1" } scene "Two" { title = "2" } }'
    const RUNTIME = 'https://example.com/blueprint-runtime.js'
    const withProps = (props: string) => SRC.replace('data', `${props} data`)

    it('inlines the player stylesheet', () => {
      expect(buildSrcdoc(SRC, RUNTIME)).toContain(`<style>${PLAYER_CSS}</style>`)
    })

    it('mounts the default player over the base chart and every scene', () => {
      const srcdoc = buildSrcdoc(SRC, RUNTIME)
      expect(srcdoc).toContain('BlueprintChart.mountScenePlayer')
      expect(srcdoc).toContain('var __BPC_PLAYER__ = {"type":"buttons","position":"left","total":3,"autoplay":false,"sceneDuration":3,"loop":false};')
      expect(srcdoc).not.toContain('createSceneController')
    })

    it('re-renders a constrained frame once it has measured the footer with the player in it', () => {
      const srcdoc = buildSrcdoc(SRC, RUNTIME)
      const mountAt = srcdoc.indexOf('BlueprintChart.mountScenePlayer')
      expect(srcdoc.lastIndexOf('requestAnimationFrame(rerenderConstrained)')).toBeGreaterThan(mountAt)
      expect(srcdoc).toContain('if (chart.querySelector(".bc-frame--constrained")) {')
    })

    it('reports an error thrown by the constrained re-render', () => {
      const srcdoc = buildSrcdoc(SRC, RUNTIME)
      const rerender = srcdoc.slice(srcdoc.indexOf('function rerenderConstrained'))
      expect(rerender).toMatch(/try \{[^}]*renderBpc[^}]*\}\s*catch \(e\) \{\s*reportError\(e\)/)
    })

    it('passes the chosen player and position', () => {
      expect(buildSrcdoc(withProps('player = "dot-stepper" playerPosition = "right"'), RUNTIME))
        .toContain('var __BPC_PLAYER__ = {"type":"dot-stepper","position":"right","total":3,"autoplay":false,"sceneDuration":3,"loop":false};')
    })

    it('passes the default playback settings', () => {
      expect(buildSrcdoc(withProps(''), RUNTIME)).toContain(
        'var __BPC_PLAYER__ = {"type":"buttons","position":"left","total":3,"autoplay":false,"sceneDuration":3,"loop":false};')
    })

    it('passes autoplay, pace and loop', () => {
      expect(buildSrcdoc(withProps('autoplay = true sceneDuration = 5 loop = true'), RUNTIME))
        .toContain('"autoplay":true,"sceneDuration":5,"loop":true}')
    })

    it('keeps autoplay but drops loop with player none', () => {
      expect(buildSrcdoc(withProps('player = "none" autoplay = true loop = true'), RUNTIME))
        .toContain('{"type":"none","position":"left","total":3,"autoplay":true,"sceneDuration":3,"loop":false}')
    })

    it.each(['player = "carousel"', 'player = ""'])('falls back to buttons for %s', (props) => {
      expect(buildSrcdoc(withProps(props), RUNTIME)).toContain('"type":"buttons","position":"left"')
    })

    it.each([
      ['no scenes', 'chart bar { data { "A" = 10 } }'],
    ])('mounts no player with %s', (_label, dsl) => {
      expect(buildSrcdoc(dsl, RUNTIME)).toContain('var __BPC_PLAYER__ = null;')
    })
  })

  it('inlines the DSL as a JS string with < escaped so it cannot break out', () => {
    document.body.innerHTML = `
      <script type="application/blueprint-chart"><img onerror="alert(1)"> test</script>
    `
    initBlueprint()

    const iframe = document.querySelector('.blueprint-chart-iframe') as HTMLIFrameElement
    // No raw markup that the iframe parser could act on.
    expect(iframe.srcdoc).not.toContain('<img')
    // `<` is unicode-escaped inside the JS string literal.
    expect(iframe.srcdoc).toContain('\\u003cimg')
  })

  it('sets sandbox attribute for security', () => {
    document.body.innerHTML = `
      <script type="application/blueprint-chart">chart bar { data { "A" = 10 } }</script>
    `
    initBlueprint()

    const iframe = document.querySelector('.blueprint-chart-iframe') as HTMLIFrameElement
    expect(iframe.getAttribute('sandbox')).toBe('allow-scripts')
  })

  it('includes chart CSS in srcdoc', () => {
    document.body.innerHTML = `
      <script type="application/blueprint-chart">chart bar { data { "A" = 10 } }</script>
    `
    initBlueprint()

    const iframe = document.querySelector('.blueprint-chart-iframe') as HTMLIFrameElement
    expect(iframe.srcdoc).toContain('<style>')
    expect(iframe.srcdoc).toContain('bc-frame-title')
  })

  describe('color scheme', () => {
    let listeners: Array<() => void>
    let matches: boolean

    beforeEach(() => {
      listeners = []
      matches = true
      window.matchMedia = vi.fn(() => ({
        get matches() {
          return matches
        },
        addEventListener: (_: string, fn: () => void) => listeners.push(fn),
        removeEventListener: (_: string, fn: () => void) => listeners.splice(listeners.indexOf(fn), 1),
      }) as unknown as MediaQueryList)
    })

    afterEach(() => {
      delete (window as Partial<Window>).matchMedia
    })

    const SCRIPT = '<script type="application/blueprint-chart">chart bar { data { "A" = 10 } }</script>'
    const LIGHT_ONLY = SCRIPT.replace('data {', 'allowDarkMode = false data {')

    it('follows prefers-color-scheme live when the host sets no theme', () => {
      document.body.innerHTML = SCRIPT
      initBlueprint()

      const iframe = document.querySelector('.blueprint-chart-iframe') as HTMLIFrameElement
      expect(iframe.srcdoc).toContain('<html data-bs-theme="dark">')
      matches = false
      listeners.forEach(fn => fn())
      expect(iframe.srcdoc).not.toContain('<html data-bs-theme="dark">')
    })

    it('keeps an explicit host data-bs-theme over the reader preference', () => {
      document.body.innerHTML = `<div data-bs-theme="light">${SCRIPT}</div>`
      initBlueprint()

      const iframe = document.querySelector('.blueprint-chart-iframe') as HTMLIFrameElement
      expect(iframe.srcdoc).not.toContain('<html data-bs-theme="dark">')
      expect(listeners).toHaveLength(0)
    })

    it.each([
      ['the reader prefers dark', LIGHT_ONLY],
      ['the host is dark', `<div data-bs-theme="dark">${LIGHT_ONLY}</div>`],
    ])('stays light without dark mode when %s', (_, html) => {
      document.body.innerHTML = html
      initBlueprint()

      const iframe = document.querySelector('.blueprint-chart-iframe') as HTMLIFrameElement
      expect(iframe.srcdoc).not.toContain('<html data-bs-theme="dark">')
    })

    it('stays light without dark mode when the reader switches to dark', () => {
      matches = false
      document.body.innerHTML = LIGHT_ONLY
      initBlueprint()
      matches = true
      listeners.forEach(fn => fn())

      const iframe = document.querySelector('.blueprint-chart-iframe') as HTMLIFrameElement
      expect(iframe.srcdoc).not.toContain('<html data-bs-theme="dark">')
    })

    it('stops following the color scheme after teardown', () => {
      document.body.innerHTML = SCRIPT
      initBlueprint()
      teardownBlueprint()

      expect(listeners).toHaveLength(0)
    })
  })

  describe('page width', () => {
    const BAR = 'chart bar { data { "A" = 10 } }'
    const SCENES = 'chart bar { data { "A" = 10 } scene "One" { title = "1" } scene "Two" { title = "2" } }'
    const renderBpc = vi.fn()
    let width: number
    let goToStep: (step: number) => void
    let observers: Array<() => void>

    function runPage(dsl: string) {
      const srcdoc = buildSrcdoc(dsl, 'https://example.com/blueprint-runtime.js')
      const page = new DOMParser().parseFromString(srcdoc, 'text/html')
      const script = page.querySelector('script:not([src])')!
      document.body.innerHTML = '<div id="chart"></div>'
      new Function(script.textContent!)()
      vi.runAllTimers()
      renderBpc.mockClear()
    }

    function resizeTo(newWidth: number) {
      width = newWidth
      observers.forEach(notify => notify())
      vi.runAllTimers()
    }

    beforeEach(() => {
      vi.useFakeTimers()
      width = 844
      observers = []
      vi.spyOn(document.body, 'clientWidth', 'get').mockImplementation(() => width)
      vi.stubGlobal('BlueprintChart', {
        renderBpc,
        mountScenePlayer: (_chart: unknown, _config: unknown, onStep: typeof goToStep) => {
          goToStep = onStep
        },
      })
      vi.stubGlobal('ResizeObserver', class {
        constructor(callback: () => void) {
          observers.push(callback)
        }

        observe() {}
      })
    })

    afterEach(() => {
      vi.useRealTimers()
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    })

    it('renders the chart again when its width changes', () => {
      runPage(BAR)
      resizeTo(343)
      expect(renderBpc).toHaveBeenCalledTimes(1)
    })

    it('does not render the chart again when only its height changes', () => {
      runPage(BAR)
      resizeTo(844)
      expect(renderBpc).not.toHaveBeenCalled()
    })

    it('sends a smaller height when the chart gets shorter than its frame', () => {
      const frameHeight = 475
      let chartHeight = 475
      const root = document.documentElement
      vi.spyOn(root, 'scrollHeight', 'get').mockImplementation(() => Math.max(frameHeight, chartHeight))
      vi.spyOn(root, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, width, chartHeight))
      const postMessage = vi.spyOn(window.parent, 'postMessage').mockImplementation(() => {})
      runPage(BAR)
      chartHeight = 210.4
      resizeTo(375)
      expect(postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ height: 211 }), '*')
    })

    it('stays on the scene shown when its width changes', () => {
      runPage(SCENES)
      goToStep(3)
      resizeTo(343)
      expect(renderBpc).toHaveBeenLastCalledWith(expect.anything(), SCENES, { sceneIndex: 1 })
    })
  })

  describe('runtime of maps', () => {
    const BASE = 'https://example.com/vendor'
    const BAR = 'chart bar-vertical { data { "A" = 10 } }'
    const MAP = 'chart map { basemap = "world-countries" }'
    const MAP_SCENE = BAR.replace(/}$/, 'scene "Where" { type = "map" } }')

    function firstRuntime(dsl: string, runtimeUrl: string): string | null | undefined {
      const srcdoc = buildSrcdoc(dsl, runtimeUrl)
      const page = new DOMParser().parseFromString(srcdoc, 'text/html')
      return page.querySelector('script[src]')?.getAttribute('src')
    }

    it.each([
      ['a chart without a map', BAR, 'lib.iife.js', 'lib.iife.js'],
      ['a map', MAP, 'lib.iife.js', 'lib.maps.iife.js'],
      ['a chart with a map in a scene', MAP_SCENE, 'lib.iife.js', 'lib.maps.iife.js'],
      ['a map and an address with a query', MAP, 'lib.iife.js?v=2', 'lib.maps.iife.js?v=2'],
      ['a map and a renamed runtime', MAP, 'runtime.js', 'lib.maps.iife.js'],
      ['a map and a renamed runtime with a path in its query', MAP, 'runtime.js?from=a/b.js', 'lib.maps.iife.js?from=a/b.js'],
      ['a chart without a map and a renamed runtime', BAR, 'runtime.js', 'runtime.js'],
      ['a map and the runtime of maps', MAP, 'lib.maps.iife.js', 'lib.maps.iife.js'],
      ['a map and the runtime of maps with a hash', MAP, 'lib.maps.iife-abc123.js', 'lib.maps.iife-abc123.js'],
    ])('loads the right file for %s', (_, dsl, given, loaded) => {
      expect(firstRuntime(dsl, `${BASE}/${given}`)).toBe(`${BASE}/${loaded}`)
    })

    function writtenScripts(runtime?: object): string[] {
      const srcdoc = buildSrcdoc(MAP, `${BASE}/lib.iife.js`)
      const page = new DOMParser().parseFromString(srcdoc, 'text/html')
      const fallback = page.querySelector('script:not([src])')!
      const write = vi.fn()
      new Function('window', 'document', fallback.textContent!)({ BlueprintChart: runtime }, { write })
      return write.mock.calls.flat()
    }

    it('falls back to the given runtime when the one of maps is missing', () => {
      expect(writtenScripts()).toEqual([`<script src="${BASE}/lib.iife.js"></script>`])
      expect(writtenScripts({})).toEqual([])
    })
  })

  describe('map sources', () => {
    const MAP = 'chart map { basemap = "world-countries" }'
    const SOURCES = { assetBase: 'https://maps.test/geo/' }
    const ATTRIBUTE = `data-map-sources='${JSON.stringify(SOURCES)}'`
    const SCRIPT = `<script type="application/blueprint-chart">${MAP}</script>`
    const defaults = mapSources()

    afterEach(() => {
      configureMapSources(defaults)
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    })

    function sentSources(): Array<Partial<MapSources>> {
      const iframes = document.querySelectorAll<HTMLIFrameElement>('.blueprint-chart-iframe')
      return [...iframes].map(({ srcdoc }) => {
        const [, json] = /var __BPC_MAP_SOURCES__ = (.*);/.exec(srcdoc) ?? []
        return JSON.parse(json ?? '{}')
      })
    }

    it.each([
      ['the script tag', SCRIPT.replace('<script', `<script ${ATTRIBUTE}`)],
      ['the page', `<main ${ATTRIBUTE}>${SCRIPT}</main>`],
      ['the page with a theme', `<main data-bs-theme="dark" ${ATTRIBUTE}>${SCRIPT}</main>`],
    ])('sends the sources set on %s to the frame', (_, html) => {
      document.body.innerHTML = html
      initBlueprint()
      expect(sentSources()).toEqual([{ ...defaults, ...SOURCES }])
    })

    it('sends the sources set with configureMapSources to the frame', () => {
      configureMapSources(SOURCES)
      document.body.innerHTML = SCRIPT
      initBlueprint()
      expect(sentSources()).toEqual([{ ...defaults, ...SOURCES }])
    })

    it('warns about sources that are not JSON and still shows every chart', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      document.body.innerHTML = `<div data-map-sources="{oops">${SCRIPT}</div>${SCRIPT}`
      initBlueprint()
      expect(sentSources()).toEqual([defaults, defaults])
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('data-map-sources'), expect.anything())
    })

    it('keeps markup in a source from closing the script of the frame', () => {
      const srcdoc = buildSrcdoc(MAP, 'https://example.com/runtime.js', 'light', { assetBase: '</script><img>' })
      expect(srcdoc).toContain('\\u003c/script>\\u003cimg>')
      expect(srcdoc).not.toContain('</script><img>')
    })

    function runFrame(runtime: Record<string, unknown>) {
      vi.stubGlobal('ResizeObserver', class {
        observe() {}
      })
      vi.stubGlobal('BlueprintChart', runtime)
      const srcdoc = buildSrcdoc(MAP, 'https://example.com/runtime.js', 'light', SOURCES)
      const page = new DOMParser().parseFromString(srcdoc, 'text/html')
      const script = page.querySelector('script:last-of-type')!
      document.body.innerHTML = '<div id="chart"></div>'
      new Function(script.textContent!)()
    }

    it('configures the frame before the chart is drawn', () => {
      const calls: string[] = []
      const configure = vi.fn(() => calls.push('configure'))
      const renderBpc = () => calls.push('render')
      runFrame({ configureMapSources: configure, renderBpc })
      expect(configure).toHaveBeenCalledWith(SOURCES)
      expect(calls).toEqual(['configure', 'render'])
    })

    it('still draws the chart with an older runtime that cannot be configured', () => {
      const renderBpc = vi.fn()
      runFrame({ renderBpc })
      expect(renderBpc).toHaveBeenCalled()
    })
  })

  // ── Empty runtime URL hardening ──────────────────────────────────

  it('does not emit an empty-src script tag when runtimeUrl is empty', () => {
    const srcdoc = buildSrcdoc('chart bar-vertical { data { "A" = 10 } }', '')

    expect(srcdoc).not.toContain('src=""')
    expect(srcdoc).toContain('blueprint-chart-error')
  })

  // ── Listener cleanup (L5) ────────────────────────────────────────

  it('attaches only one window message listener across repeated init() calls', () => {
    const addSpy = vi.spyOn(window, 'addEventListener')
    const removeSpy = vi.spyOn(window, 'removeEventListener')

    document.body.innerHTML = `
      <script type="application/blueprint-chart">chart bar { data { "A" = 10 } }</script>
    `
    initBlueprint()
    initBlueprint()
    initBlueprint()

    const adds = addSpy.mock.calls.filter(c => c[0] === 'message')
    const removes = removeSpy.mock.calls.filter(c => c[0] === 'message')
    expect(adds.length - removes.length).toBe(1)

    addSpy.mockRestore()
    removeSpy.mockRestore()
  })

  it('teardownBlueprint detaches the window message listener', () => {
    const removeSpy = vi.spyOn(window, 'removeEventListener')

    document.body.innerHTML = `
      <script type="application/blueprint-chart">chart bar { data { "A" = 10 } }</script>
    `
    initBlueprint()
    teardownBlueprint()

    const removes = removeSpy.mock.calls.filter(c => c[0] === 'message')
    expect(removes.length).toBeGreaterThanOrEqual(1)
    removeSpy.mockRestore()
  })
})
