import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parse } from '../../../dsl/parser'
import { astToDefinition } from '../../../render/ast-to-definition'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { renderChart } from '../../../render/render-chart'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'
import { setReaderView } from './interaction'
import { controlClock, sceneChangeMs } from './test-helpers'

const DATA = 'data { series = "A","B" "FRA" = 10,300 "DEU" = 20,100 "ESP" = 30,200 }'
const VIEW = 'center = "5,45" zoom = 4'
const STORY = `title = "Old title" description = "Old text" ${DATA} regions { value = "A" }
  scene "Next" { title = "New title" description = "New text" ${VIEW} regions { value = "B" } }
  scene "Last" { title = "Last title" center = "100,40" zoom = 3 }`

describe('texts and legend between scenes', () => {
  let container: HTMLElement
  let advance: (ms: number) => Promise<void>

  const all = (selector: string) => [...container.querySelectorAll<HTMLElement | SVGElement>(selector)]
  const textsOf = (selector: string) => all(selector).map(({ textContent }) => textContent)
  const titles = () => textsOf('.bc-frame-title')
  const legends = () => all('.bc-map__legend')
  const leaving = () => all('.bc-frame-leaving, .bc-map__leaving')

  /** What the reader sees of an element, through its parents. */
  function opacityOf(element: HTMLElement | SVGElement): number {
    const own = element.style.opacity || '1'
    const parent = element.parentElement
    return Number(own) * (parent ? opacityOf(parent) : 1)
  }

  const opacities = (selector: string) => all(selector).map(opacityOf)

  function play(body: string): (sceneIndex?: number) => number {
    const definition = astToDefinition(parse(`chart map { ${body} }`))
    renderChart(container, definition)
    return (sceneIndex = 0) => {
      renderChart(container, definition, { sceneIndex, transition: true })
      return sceneChangeMs(container)
    }
  }

  function expectSettled(title: string): void {
    expect(leaving()).toHaveLength(0)
    expect(titles()).toEqual([title])
    expect(legends()).toHaveLength(1)
    expect(opacities('.bc-frame-title, .bc-frame-description, .bc-map__legend')).toEqual([1, 1, 1])
  }

  beforeEach(async () => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
    await loadBasemap('world-countries')
    container = document.createElement('div')
    document.body.replaceChildren(container)
    advance = controlClock()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it.each(['.bc-frame-title', '.bc-frame-description', '.bc-map__legend'])('cross-fades %s in step with the map', async (selector) => {
    const goToScene = play(STORY)
    const [before] = textsOf(selector)
    const duration = goToScene()
    const [after] = textsOf(selector)
    expect(after).not.toBe(before)
    expect(textsOf(selector)).toEqual([after, before])
    expect(opacities(selector)).toEqual([0, 1])
    await advance(duration / 2)
    const [entering, exiting] = opacities(selector)
    expect(entering).toBeCloseTo(0.5, 1)
    expect(exiting).toBeCloseTo(0.5, 1)
    await advance(duration)
    expectSettled('New title')
  })

  it('cross-fades when the view stays the same', async () => {
    const goToScene = play(`title = "Old title" description = "Text" ${DATA} regions { value = "A" }
      scene "Next" { title = "New title" regions { value = "B" } }`)
    const duration = goToScene()
    await advance(duration / 2)
    expect(opacities('.bc-frame-title')[0]).toBeCloseTo(0.5, 1)
    expect(opacities('.bc-map__legend')[0]).toBeCloseTo(0.5, 1)
    await advance(duration)
    expectSettled('New title')
  })

  it.each(['quantize', 'continuous'])('keeps the texts and the legend that stay the same (%s)', async (steps) => {
    const goToScene = play(`title = "Title" description = "Text" ${DATA} regions { value = "A" steps = "${steps}" } scene "Next" { ${VIEW} }`)
    const duration = goToScene()
    await advance(duration / 2)
    expect(sceneChangeMs(container)).toBe(duration)
    expectSettled('Title')
  })

  it('only fades the text that changes', async () => {
    const goToScene = play(`title = "Old title" description = "Text" scene "Next" { title = "New title" ${VIEW} }`)
    const duration = goToScene()
    await advance(duration / 2)
    const [description, previous] = all('.bc-frame-description')
    expect(opacityOf(description)).toBe(1)
    expect(previous.style.visibility).toBe('hidden')
  })

  it('fades out a legend that leaves, where it was', async () => {
    const goToScene = play(`${DATA} symbols { size = "A" } scene "Next" { ${VIEW} symbols { visible = false } }`)
    const origin = container.querySelector('.bc-map__legend')!.parentElement!.getAttribute('transform')!
    const duration = goToScene()
    await advance(duration / 2)
    const [group] = all('.bc-map__leaving')
    const plot = group.parentElement!.getAttribute('transform')!
    const [left, top] = plot.match(/-?[\d.]+/g)!.map(Number)
    expect(group.querySelector('.bc-map__legend__size')).not.toBeNull()
    expect(group.getAttribute('transform')).toBe(`translate(${-left},${-top}) ${origin}`)
  })

  it('keeps the hatching of a legend that leaves', () => {
    const goToScene = play(`${DATA} regions { value = "A" } scene "Next" { ${VIEW} regions { value = "B" } }`)
    goToScene()
    const [hatch] = all('.bc-map__leaving .bc-map__legend__no-data-hatch')
    const id = hatch.getAttribute('fill')!.slice('url(#'.length, -1)
    expect(container.querySelector(`pattern[id="${id}"]`)).not.toBeNull()
  })

  it('hides what leaves from screen readers and from the pointer', () => {
    play(STORY)()
    expect(leaving()).toHaveLength(2)
    leaving().forEach((element) => {
      expect(element.getAttribute('aria-hidden')).toBe('true')
      expect(element.style.pointerEvents).toBe('none')
    })
  })

  it('goes on from what is on screen when the next scene interrupts', async () => {
    const goToScene = play(STORY)
    const duration = goToScene(0)
    await advance(duration / 2)
    const seen = [...opacities('.bc-frame-title'), ...opacities('.bc-map__legend')]
    const nextDuration = goToScene(1)
    const [lastTitle, ...olderTitles] = opacities('.bc-frame-title')
    const [lastLegend, ...olderLegends] = opacities('.bc-map__legend')
    expect([lastTitle, lastLegend]).toEqual([0, 0])
    expect([...olderTitles, ...olderLegends]).toEqual(seen)
    await advance(nextDuration * 2)
    expectSettled('Last title')
  })

  it('goes on fading when the chart is drawn again in the middle, on a resize for example', async () => {
    const goToScene = play(STORY)
    const duration = goToScene()
    await advance(duration / 2)
    const seen = opacities('.bc-frame-title')
    const rest = goToScene()
    expect(titles()).toEqual(['New title', 'New title', 'Old title'])
    expect(opacities('.bc-frame-title')).toEqual([0, ...seen])
    await advance(rest * 2)
    expectSettled('New title')
  })

  it('shows the new texts at once when the reader moves the map', async () => {
    const goToScene = play(`interactive = true ${STORY}`)
    const duration = goToScene()
    await advance(duration / 2)
    setReaderView(container, { center: [100, 40], zoom: 5 })
    await advance(50)
    expectSettled('New title')
  })

  it('switches at once with reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    play(STORY)()
    expectSettled('New title')
  })

  it('switches at once without a transition', () => {
    const definition = astToDefinition(parse(`chart map { ${STORY} }`))
    renderChart(container, definition)
    renderChart(container, definition, { sceneIndex: 0 })
    expectSettled('New title')
  })
})
