import { beforeEach, describe, expect, it } from 'vitest'
import { parse } from '../../../dsl/parser'
import { astToDefinition } from '../../../render/ast-to-definition'
import { loadGeoAsset } from '../../../render/backends/geo-loader'
import { renderChart } from '../../../render/render-chart'
import { resolvePalette } from '../../palettes'
import { clearAssets, setAssetLoader } from './asset-store'
import { loadBasemap } from './basemaps'

const EIGHT_PARTIES = {
  'Alabama': 'Orange', 'Alaska': 'Green', 'Arizona': 'Purple', 'California': 'Red', 'Colorado': 'Blue',
  'Florida': 'Teal', 'Georgia': 'Brown', 'Illinois': 'Pink', 'Kansas': 'Orange', 'Maine': 'Green',
  'Michigan': 'Purple', 'Minnesota': 'Red', 'Montana': 'Blue', 'Nevada': 'Teal', 'New York': 'Brown',
  'Ohio': 'Pink', 'Oregon': 'Orange', 'Texas': 'Green', 'Utah': 'Purple', 'Virginia': 'Red',
  'Washington': 'Blue', 'Wyoming': 'Teal',
}

describe('colors of the categories of a map', () => {
  let container: HTMLElement

  const all = (selector: string) => [...container.querySelectorAll(selector)]
  const notice = () => container.querySelector('.bc-map__notice')?.textContent ?? ''
  const legend = () => all('.bc-map__legend__item').map(item => item.textContent)
  const legendColors = () => all('.bc-map__legend__item rect:not(.bc-map__legend__no-data-hatch)').map(swatch => swatch.getAttribute('fill'))
  const region = (label: string) => container.querySelector(`.bc-map__region[aria-label="${label}"]`)!

  function draw(parties: Record<string, string>, layer = 'regions { value = "Party" }'): void {
    const rows = Object.entries(parties).map(([state, party]) => `"${state}" = 1,"${party}"`)
    const source = `chart map {
      basemap = "us-states-hex"
      data {
        series = "Seats","Party"
        ${rows.join('\n')}
      }
      ${layer}
    }`
    renderChart(container, astToDefinition(parse(source)))
  }

  beforeEach(async () => {
    clearAssets()
    setAssetLoader(loadGeoAsset)
    await loadBasemap('us-states-hex')
    container = document.createElement('div')
    document.body.replaceChildren(container)
  })

  it('never gives one color to two of eight categories', () => {
    draw(EIGHT_PARTIES)
    const colors = legendColors()
    expect(new Set(colors).size).toBe(colors.length)
  })

  it('groups the rarest categories as "Other" and says so', () => {
    draw(EIGHT_PARTIES)
    expect(legend()).toEqual(expect.arrayContaining(['Orange', 'Green', 'Purple', 'Red', 'Blue', 'Teal', 'Other']))
    expect(legend()).not.toContain('Brown')
    expect(notice()).toMatch(/^2 values grouped as "Other": (Brown, Pink|Pink, Brown)$/)
  })

  it('still says so when the notice about the rows left out is hidden', () => {
    draw(EIGHT_PARTIES, 'rowNotice = false regions { value = "Party" }')
    expect(notice()).toContain('2 values grouped as "Other"')
  })

  it('keeps the name of a grouped category on its region', () => {
    draw(EIGHT_PARTIES)
    const georgia = region('Georgia: Brown')
    const ohio = region('Ohio: Pink')
    expect(georgia.getAttribute('data-legend-key')).toBe('Other')
    expect(georgia.getAttribute('fill')).toBe(ohio.getAttribute('fill'))
    expect(container.querySelector('svg.bc-map desc')!.textContent).toContain('in 8 categories')
  })

  it('adds a category already named "Other" to the group', () => {
    draw({ ...EIGHT_PARTIES, Alabama: 'Other', Kansas: 'Other', Oregon: 'Other', Texas: 'Other' })
    expect(legend().filter(label => label === 'Other')).toHaveLength(1)
    expect(region('Alabama: Other').getAttribute('fill')).toBe(region('Ohio: Pink').getAttribute('fill'))
    expect(notice()).toBe('1 value grouped as "Other": Pink')
  })

  it('leaves a category named "other" out of the notice', () => {
    draw({ ...EIGHT_PARTIES, Alabama: 'other', Kansas: 'other', Oregon: 'other', Texas: 'other' })
    expect(legend()).not.toContain('other')
    expect(notice()).toBe('1 value grouped as "Other": Pink')
  })

  it('gives a single extra category a gray under its own name and says so', () => {
    draw({ ...EIGHT_PARTIES, Illinois: 'Orange', Ohio: 'Orange' })
    expect(legend()).toContain('Brown')
    expect(legend()).not.toContain('Other')
    expect(new Set(legendColors()).size).toBe(8)
    expect(notice()).toBe('1 value has no color of its own: Brown')
  })

  it('has nothing to say when the single extra category is named "Other"', () => {
    draw({ ...EIGHT_PARTIES, 'Georgia': 'Other', 'New York': 'Other', 'Illinois': 'Orange', 'Ohio': 'Orange' })
    expect(legend()).toContain('Other')
    expect(notice()).toBe('')
  })

  it('leaves a map with a color for each category as it was', () => {
    draw({ Alabama: 'Orange', Alaska: 'Green' })
    const [first, second] = resolvePalette('Blueprint')!
    expect(legendColors().slice(0, 2)).toEqual([first, second])
    expect(notice()).toBe('')
  })

  it('groups the extra categories of symbols too', () => {
    draw(EIGHT_PARTIES, 'symbols { size = "Seats" color = "Party" }')
    expect(legend()).toContain('Other')
    expect(notice()).toContain('2 values grouped as "Other"')
  })

  it('groups and names the same categories in every scene that shares the scale', () => {
    const source = `chart map {
      basemap = "us-states-hex"
      data { series = "Seats","Party" "Alabama" = 1,"A" "Alaska" = 1,"B" "Arizona" = 1,"C" "California" = 1,"D" "Texas" = 1,"A" "Utah" = 1,"B" }
      colors = "#2563A0,#D4A63A"
      regions { value = "Party" sharedScale = true }
      scene { data { series = "Seats","Party" "Alabama" = 1,"A" "Alaska" = 1,"B" "Arizona" = 1,"E" } }
    }`
    const definition = astToDefinition(parse(source))
    renderChart(container, definition)
    const baseLegend = legend().filter(label => label !== 'No data')
    const baseNotice = notice()
    renderChart(container, definition, { sceneIndex: 0 })
    expect(baseLegend).toEqual(['B', 'A', 'Other'])
    expect(baseNotice).toMatch(/^3 values grouped as "Other": [CDE], [CDE], [CDE]$/)
    expect(legend()).toEqual(expect.arrayContaining(baseLegend))
    expect(notice()).toBe(baseNotice)
  })
})
