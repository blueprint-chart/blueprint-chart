import { readFileSync } from 'node:fs'
import { test, expect, type Page } from '@playwright/test'
import { urlSafeB64Encode } from './support/bpc64'

const SAMPLES = new URL('../packages/lib/src/samples/', import.meta.url)
const TILE = readFileSync(new URL('../packages/lib/src/charts/types/map/tiles/__fixtures__/14-8299-5634.pbf', import.meta.url))
const TILE_JSON = { tiles: ['https://tiles.openfreemap.org/{z}/{x}/{y}.pbf'] }
const REGION = '.bc-frame-body path.bc-map__region'
const THEMES = ['light', 'dark'] as const
const MAP_SAMPLES = [
  { id: 'world-life-expectancy', mark: 'path.bc-map__region[data-region-id="FRA"]' },
  { id: 'us-county-unemployment', mark: 'path.bc-map__region[data-region-id="01001"]:not(.bc-map__region--no-data)' },
  { id: 'earthquakes-symbols', mark: '.bc-map__symbol' },
  { id: 'paris-locator', mark: 'g.bc-map__marker' },
  { id: 'europe-combined', mark: '.bc-map__symbol' },
  { id: 'sahel-story', mark: 'path.bc-map__region[data-region-id="MLI"]' },
]

const readSample = (id: string) => readFileSync(new URL(`${id}.bpc`, SAMPLES), 'utf8')

function titleOf(id: string): string {
  const [, title] = /title = "(.+)"/.exec(readSample(id))!
  return title
}

async function setTheme(page: Page, theme: typeof THEMES[number]) {
  await page.goto('/')
  await page.evaluate(value => localStorage.setItem('bc-theme', JSON.stringify({ theme: value })), theme)
  await page.reload()
  // The next page only differs by its hash, which the app ignores until it has started.
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}

async function openExport(page: Page, id: string, mark = REGION) {
  await page.goto(`/#/copy?bpc64=${urlSafeB64Encode(readSample(id))}`)
  await expect(page.locator(mark).first()).toBeVisible()
  await page.locator('.navigation-stepper-tabs__step', { hasText: 'Export' }).click()
  await expect(page).toHaveURL(/\/export$/)
  await expect(page.locator(mark).first()).toBeVisible()
}

async function download(page: Page, format: string): Promise<Buffer> {
  await page.locator('[title="Download"], [aria-label="Download"]').first().click()
  const card = page.locator('.format-card', { hasText: format })
  const pending = page.waitForEvent('download')
  await card.getByRole('button', { name: 'Download', exact: true }).click()
  const file = await pending
  return readFileSync(await file.path())
}

/** Colors of a picture, on a blank page. */
async function countColors(page: Page, png: Buffer): Promise<number> {
  await page.goto('about:blank')
  return page.evaluate(async (source) => {
    const image = new Image()
    image.src = source
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const { data } = context.getImageData(0, 0, image.width, image.height)
    return new Set(new Uint32Array(data.buffer)).size
  }, `data:image/png;base64,${png.toString('base64')}`)
}

test.beforeEach(async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', (route) => {
    const isTile = route.request().url().endsWith('.pbf')
    const headers = { 'Access-Control-Allow-Origin': '*' }
    return route.fulfill(isTile ? { headers, body: TILE } : { headers, json: TILE_JSON })
  })
})

for (const theme of THEMES) {
  test(`SVG download of a ${theme} map opens standalone`, async ({ page }) => {
    await setTheme(page, theme)
    await openExport(page, 'world-life-expectancy')
    await expect(page.locator('html')).toHaveAttribute('data-bs-theme', theme)
    const strokeOf = () => page.locator('path.bc-map__region').first().evaluate(region => getComputedStyle(region).stroke)
    const stroke = await strokeOf()
    const svg = (await download(page, 'SVG')).toString('utf8')
    const references = [...svg.matchAll(/(?:href|src)="([^"]*)"|url\(([^)]*)\)/g)].map(([, link, url]) => link ?? url)
    expect(references.filter(reference => !/^["']?(#|data:|&quot;#)/.test(reference))).toEqual([])

    await page.goto(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`)
    await expect(page.locator('path.bc-map__region')).toHaveCount(176)
    await expect(page.locator('path.bc-map__region[data-region-id="ATA"]')).toHaveCount(0)
    expect(await strokeOf()).toBe(stroke)
  })
}

for (const { id, mark } of MAP_SAMPLES) {
  test(`SVG download of ${id} keeps every text inside the picture`, async ({ page }) => {
    await openExport(page, id, `.bc-frame-body ${mark}`)
    const svg = await download(page, 'SVG')
    await page.route('**/export.svg', route => route.fulfill({ contentType: 'image/svg+xml', body: svg }))
    await page.goto('/export.svg')
    const texts = page.locator('svg > text')
    await expect(texts.first()).toBeVisible()
    const cutTexts = await texts.evaluateAll((elements) => {
      const { width, height } = document.documentElement.getBoundingClientRect()
      const cut = elements.filter((element) => {
        const { left, top, right, bottom } = element.getBoundingClientRect()
        return left < 0 || top < 0 || right > width || bottom > height
      })
      return cut.map(element => element.textContent)
    })
    expect(cutTexts).toEqual([])
  })
}

const FRAMED_MARKS = [
  { id: 'paris-locator', marks: 'g.bc-map__marker', count: 4 },
  { id: 'europe-combined', marks: '.bc-map__symbol, .bc-map__region:is([data-region-id="ES"], [data-region-id="TR"])', count: 36 },
  { id: 'earthquakes-symbols', marks: '.bc-map__symbol', count: 53 },
]

for (const width of [320, 375, 535, 1280]) {
  for (const { id, marks, count } of FRAMED_MARKS) {
    test(`${id} shows its marks whole on a screen of ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await page.goto(`/#/render?bpc64=${urlSafeB64Encode(readSample(id))}`)
      const drawn = page.locator(`.bc-frame-body :is(${marks})`)
      await expect(drawn).toHaveCount(count)
      const findCutMarks = () => drawn.evaluateAll((elements) => {
        const svg = document.querySelector('.bc-frame-body svg.bc-map')!
        const map = svg.getBoundingClientRect()
        const legend = svg.querySelector('.bc-map__legend')!.getBoundingClientRect()
        const cut = elements.filter((element) => {
          const { left, top, right, bottom } = element.getBoundingClientRect()
          const isOutside = left < map.left || top < map.top || right > map.right || bottom > map.bottom
          const isCovered = left < legend.right && right > legend.left && top < legend.bottom && bottom > legend.top
          return isOutside || isCovered
        })
        return cut.map(element => element.outerHTML.slice(0, 150))
      })
      // The map is drawn again when its tiles arrive, which detaches the marks being measured.
      await expect.poll(findCutMarks).toEqual([])
    })
  }
}

async function openFixedHeightSvg(page: Page, title: string) {
  const dsl = readSample('world-life-expectancy')
    .replace(/title = ".+"/, `title = "${title}"\n  heightMode = "fixed"\n  fixedHeight = 300`)
  await page.goto(`/#/copy?bpc64=${urlSafeB64Encode(dsl)}`)
  await expect(page.locator(REGION).first()).toBeVisible()
  await page.locator('.navigation-stepper-tabs__step', { hasText: 'Export' }).click()
  await expect(page).toHaveURL(/\/export$/)
  await expect(page.locator(REGION).first()).toBeVisible()
  const svg = await download(page, 'SVG')
  await page.route('**/export.svg', route => route.fulfill({ contentType: 'image/svg+xml', body: svg }))
  await page.goto('/export.svg')
}

test('SVG download of a chart with a fixed height shows its texts', async ({ page }) => {
  await openFixedHeightSvg(page, 'Fixed height')
  const texts = page.locator('svg > text')
  await expect(texts.first()).toHaveText('Fixed height')
  const coveredTexts = await texts.evaluateAll((elements) => {
    const covered = elements.filter((element) => {
      const { left, top, width, height } = element.getBoundingClientRect()
      const topmost = document.elementFromPoint(left + width / 2, top + height / 2)
      return topmost !== element
    })
    return covered.map(element => element.textContent)
  })
  expect(coveredTexts).toEqual([])
})

test('SVG download keeps a shortened title inside its margins', async ({ page }) => {
  await openFixedHeightSvg(page, 'i '.repeat(800).trim())
  const lastLine = page.locator('svg > text', { hasText: 'i…' })
  await expect(lastLine).toHaveCount(1)
  const margins = await lastLine.evaluate((element) => {
    const { width } = document.documentElement.getBoundingClientRect()
    const { left, right } = element.getBoundingClientRect()
    return { left, right: width - right }
  })
  expect(margins.right).toBeGreaterThanOrEqual(margins.left)
})

test('SVG download with a dark canvas in a light page has light names under the axis', async ({ page }) => {
  await setTheme(page, 'light')
  const dsl = 'chart bar-vertical { title = "Bars" data { "A" = 10 "B" = 20 } }'
  await page.goto(`/#/copy?bpc64=${urlSafeB64Encode(dsl)}`)
  await page.locator('.navigation-stepper-tabs__step', { hasText: 'Export' }).click()
  await expect(page).toHaveURL(/\/export$/)
  await page.getByRole('button', { name: 'View options' }).click()
  await page.locator('.canvas-view-picker__modes').getByText('Dark').click()
  await expect(page.locator('.export-panel__canvas')).toHaveAttribute('data-bs-theme', 'dark')
  const textColor = await page.locator('.bc-frame').evaluate(frame => getComputedStyle(frame).color)
  const svg = await download(page, 'SVG')
  await page.route('**/export.svg', route => route.fulfill({ contentType: 'image/svg+xml', body: svg }))
  await page.goto('/export.svg')
  const name = page.locator('.tick text', { hasText: 'A' })
  await expect(name).toHaveCSS('fill', textColor)
})

test('PNG download is not blank', async ({ page }) => {
  await openExport(page, 'world-life-expectancy')
  const png = await download(page, 'PNG')
  expect(await countColors(page, png)).toBeGreaterThan(3)
})

test('PNG download of a chart with overlays is not blank', async ({ page }) => {
  await openExport(page, 'household-income-change', '.bc-frame-body .bc-overlay-range')
  const png = await download(page, 'PNG')
  expect(await countColors(page, png)).toBeGreaterThan(3)
})

test('PNG download leaves out the characters that a picture cannot hold', async ({ page }) => {
  const dsl = `chart bar-vertical {
  title = "No\\u001f title"
  overlay "Lo\\u001fw" { color = "#e15759" }
  data {
    series = "V","Lo\\u001fw"
    "a" = 10,8
    "b" = 20,18
  }
}`
  await page.goto(`/#/copy?bpc64=${urlSafeB64Encode(dsl)}`)
  await expect(page.locator('.bc-frame-body .bc-bar').first()).toBeVisible()
  await page.locator('.navigation-stepper-tabs__step', { hasText: 'Export' }).click()
  await expect(page).toHaveURL(/\/export$/)
  const png = await download(page, 'PNG')
  expect(await countColors(page, png)).toBeGreaterThan(3)
})

test('the embed code renders the map and its scenes in an iframe', async ({ page, baseURL }) => {
  await openExport(page, 'sahel-story')
  await page.locator('[title="Embed"], [aria-label="Embed"]').first().click()
  const code = await page.locator('.export-embed-block__pre code').innerText()
  expect(code).toContain('<iframe')
  await page.route(`${baseURL}/embed-host`, route => route.fulfill({ contentType: 'text/html', body: `<!doctype html>${code}` }))
  await page.goto('/embed-host')

  const chart = page.frameLocator('iframe')
  const mali = chart.locator('path.bc-map__region[data-region-id="MLI"]')
  await expect(mali).toBeVisible()
  const width = async () => (await mali.boundingBox())!.width
  const start = await width()
  const next = chart.getByRole('button', { name: 'Next scene' })
  await next.click()
  await next.click()
  await expect.poll(width).toBeGreaterThan(start * 2)
})

for (const theme of THEMES) {
  test(`each map sample opens from the new-chart flow and renders in ${theme}`, async ({ page }) => {
    test.slow()
    await setTheme(page, theme)
    for (const { id, mark } of MAP_SAMPLES) {
      await page.goto('/#/new')
      await page.locator('.data-upload-samples__card', { hasText: titleOf(id) }).click()
      const visualize = page.locator('.navigation-stepper-tabs__step', { hasText: 'Visualize' })
      await visualize.click()
      await expect(page.locator(`.bc-frame-body ${mark}`).first()).toBeVisible()
      await expect(page.locator('.bc-frame-body .bc-map__notice')).toHaveCount(0)
      await expect(page.locator('html')).toHaveAttribute('data-bs-theme', theme)
    }
  })
}
