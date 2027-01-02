import { test, expect, type Page } from '@playwright/test'
import { urlSafeB64Encode } from './support/bpc64'
import { gotoRender } from './support/render'

const TSV = 'Country\tLife expectancy\nFrance\t82.5\nJapan\t84.8\nNigeria\t53.9'
const WIDE_TSV = 'Country\tRate\tTotal\nFrance\t82.5\t1\nJapan\t84.8\t50\nNigeria\t53.9\t99'
const SCENE_ONLY = 'chart map { title = "Scene only" basemap = "none" scene "Lyon" { title = "Lyon" marker "Lyon" { at = "4.84,45.76" } } }'
const FRANCE = '.bc-frame-body path.bc-map__region[data-region-id="FRA"]'
const CALIFORNIA = '.bc-frame-body path.bc-map__region[data-region-id="06"]'

async function createMap(page: Page, tsv: string) {
  await page.goto('/#/new')
  await page.locator('textarea').fill(tsv)
  await page.locator('button', { hasText: 'Load data' }).click()
  await page.locator('.navigation-stepper-tabs__step', { hasText: 'Visualize' }).click()
  await page.locator('[aria-label="Chart Type"]').click()
  await page.locator('.editor-chart-type-picker button[value="map"]').click()
  await expect(page.locator(FRANCE)).toBeVisible()
}

const fillOf = (page: Page) => page.locator(FRANCE).getAttribute('fill')
const strokeOf = (page: Page) => page.locator(FRANCE).evaluate(region => getComputedStyle(region).stroke)
/** Follows the zoom, but not the height of the map, which changes with the first scene. */
const widthOf = (page: Page) => page.locator<SVGPathElement>(FRANCE).evaluate(region => region.getBBox().width.toFixed(1))

test('new map from pasted data', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await createMap(page, TSV)
  await expect(page.locator('.bc-map__legend__item')).not.toHaveCount(0)
  await expect(page.locator('.bc-frame-body .bc-map__notice')).toHaveCount(0)
  const lightStroke = await strokeOf(page)

  await page.evaluate(() => localStorage.setItem('bc-theme', JSON.stringify({ theme: 'dark' })))
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-bs-theme', 'dark')
  await expect(page.locator(FRANCE)).toBeVisible()
  expect(await strokeOf(page)).not.toBe(lightStroke)

  await page.locator('.chart-edit-toolbar [aria-label="View options"]').click()
  await page.locator('.canvas-view-picker').getByText('BPC', { exact: true }).click()
  await expect(page.locator('.cm-content')).toContainText('chart map {')
  await expect(page.locator('.cm-content')).toContainText('regions {')
})

test('pasted numbers with thousands separators are drawn as numbers', async ({ page }) => {
  await createMap(page, 'Country\tRate\nFrance\t1,234\nJapan\t7,500\nNigeria\t3,100')
  await expect(page.locator('.bc-frame-body').getByRole('img', { name: /^Japan: 7,?500$/ })).toHaveCount(1)

  await page.locator('[aria-label="Chart Type"]').click()
  await page.locator('.editor-chart-type-picker button[value="bar-vertical"]').click()
  const bars = page.locator('.bc-frame-body .bc-bar')
  await expect(bars).toHaveCount(3)
  const shortestBar = () => bars.evaluateAll(marks => Math.min(...marks.map(mark => mark.getBoundingClientRect().height)))
  await expect.poll(shortestBar).toBeGreaterThan(10)
})

test('numbers pasted with a decimal comma stay the same when loaded again after a reload', async ({ page }) => {
  await page.goto('/#/new')
  await page.locator('textarea').fill('Country\tRate\nFrance\t1,234\nJapan\t7,500\nNigeria\t3,100')
  await page.getByRole('button', { name: 'Load data' }).click()
  await page.locator('[aria-label="Parsing"]').click()
  await page.locator('.data-parse-settings__field', { hasText: 'Decimal Separator' }).getByRole('button').first().click()
  await page.getByText('Comma (,)', { exact: true }).last().click()
  const firstRow = page.locator('.data-check-table tbody tr').first()
  await expect(firstRow).toContainText('1.234')
  await page.locator('.navigation-stepper-tabs__step', { hasText: 'Visualize' }).click()
  await page.waitForURL(/visualize$/)

  await page.reload()
  await page.getByRole('tab', { name: 'Data' }).click()
  await page.getByRole('button', { name: 'Replace data' }).click()
  await page.getByRole('button', { name: 'Load data' }).click()
  await expect(firstRow).toContainText('1.234')
})

test('a map opens again after its data got a row with only a name', async ({ page }) => {
  await createMap(page, WIDE_TSV)
  await page.locator('.navigation-icon-rail').getByLabel('Layers', { exact: true }).click()
  await expect(page.locator('.map-layers-section')).toBeVisible()
  await page.getByRole('tab', { name: 'Data' }).click()
  await page.getByRole('button', { name: 'Replace data' }).click()
  await page.locator('textarea').fill('Country,2022,2023\nFrance,1,10\nSpain,2,20\nItaly,3,30\nGermany')
  await page.getByRole('button', { name: 'Load data' }).click()
  await page.locator('.navigation-stepper-tabs__step', { hasText: 'Visualize' }).click()
  await expect(page.locator('.map-layers-section')).toBeVisible()
  await expect(page.locator(FRANCE)).toBeVisible()

  await page.reload()
  await expect(page).toHaveURL(/visualize$/)
  await expect(page.locator(FRANCE)).toBeVisible()
})

test('the messages of the code editor can be read in dark mode', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('bc-theme', JSON.stringify({ theme: 'dark' })))
  await createMap(page, TSV)
  await page.locator('.chart-edit-toolbar [aria-label="View options"]').click()
  await page.locator('.canvas-view-picker').getByText('BPC', { exact: true }).click()
  await page.locator('.cm-content').click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText('chart map { inset { size = 400 } }')
  await page.locator('.cm-lint-marker-error').hover()

  const tooltip = page.locator('.cm-tooltip')
  await expect(tooltip).toContainText('size must be a number from 1 to 100')
  await expect(tooltip).toHaveCSS('color', 'rgb(237, 237, 237)')
  await expect(tooltip).toHaveCSS('background-color', 'rgb(31, 31, 31)')
})

test('low values recede on a dark page and on a light one', async ({ page }) => {
  await gotoRender(page, 'chart map { data { "France" = 1 "Spain" = 2 "Brazil" = 3 } regions { } }')
  // One read for both regions: a redraw between two reads would detach the first one.
  const isLowestPaler = () => page.evaluate(() => {
    const [lowest, highest] = ['FRA', 'BRA'].map((id) => {
      const region = document.querySelector(`.bc-frame-body path.bc-map__region[data-region-id="${id}"]`)!
      const channels = getComputedStyle(region).fill.match(/\d+/g)!
      return channels.map(Number).reduce((sum, channel) => sum + channel, 0)
    })
    return lowest > highest
  })
  const setTheme = async (theme: string) => {
    await page.evaluate(value => localStorage.setItem('bc-theme', JSON.stringify({ theme: value })), theme)
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-bs-theme', theme)
    await expect(page.locator(FRANCE)).toBeVisible()
  }
  await setTheme('light')
  await expect.poll(isLowestPaler).toBe(true)
  await setTheme('dark')
  await expect.poll(isLowestPaler).toBe(false)
})

test('a map with a marker and no data',async ({ page }) => {
  await gotoRender(page, 'chart map { marker "Paris" { at = "2.35,48.85" } }')
  await expect(page.locator('.bc-frame-body g.bc-map__marker')).toHaveCount(1)
  await expect(page.locator('.bc-map__marker-labels text')).toHaveText('Paris')
})

test('a map without data that only a scene fills can be exported', async ({ page }) => {
  const marker = page.locator('.bc-frame-body g.bc-map__marker')
  const payload = urlSafeB64Encode(SCENE_ONLY)
  await page.goto(`/#/copy?bpc64=${payload}`)
  await expect(page).toHaveURL(/\/visualize$/)
  await page.locator('.scene-timeline [aria-label="Next scene"]').click()
  await expect(marker).toHaveCount(1)
  await page.locator('.navigation-stepper-tabs__step', { hasText: 'Export' }).click()
  await expect(page).toHaveURL(/\/export$/)
  await expect(marker).toHaveCount(1)
})

test('the embed of a map that only a scene fills reaches that scene and comes back', async ({ page }) => {
  const card = page.locator('.render-page__card')
  const next = card.getByRole('button', { name: 'Next scene' })
  const payload = urlSafeB64Encode(SCENE_ONLY)
  await page.goto(`/#/render?bpc64=${payload}`)
  await expect(card).toContainText('No data to preview')
  await next.click()
  await expect(card.locator('g.bc-map__marker')).toHaveCount(1)
  await card.getByRole('button', { name: 'Previous scene' }).click()
  await expect(card).toContainText('No data to preview')
  await expect(next).toBeEnabled()
})

test('the regions of a map are one tab stop, with a ring for the keyboard only', async ({ page }) => {
  const mark = (name: string) => page.locator('.bc-frame-body').getByRole('img', { name })
  const ring = page.locator('.bc-map__focus-ring')
  await gotoRender(page, 'chart map { tooltips = true legend = false data { "France" = 82.5 "Japan" = 84.8 "Nigeria" = 53.9 } regions { } }')
  await mark('Nigeria: 53.9').click()
  await expect(mark('Nigeria: 53.9')).toBeFocused()
  await expect(ring).toBeHidden()

  await page.keyboard.press('ArrowLeft')
  await expect(mark('Japan: 84.8')).toBeFocused()
  await expect(ring).toBeVisible()
  await expect(page.locator('.bc-tooltip')).toHaveText('Japan: 84.8')
  await page.keyboard.press('Tab')
  await expect(page.locator('.bc-map :focus')).toHaveCount(0)
  await page.keyboard.press('Shift+Tab')
  await expect(mark('Japan: 84.8')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator('.bc-frame-body svg.bc-map')).toBeFocused()
  await expect(ring).toHaveCount(0)
})

for (const step of ['published', 'Visualize']) {
  test(`a narrow map of a fixed height only leaves room for the annotations in view (${step})`, async ({ page }) => {
    const view = 'heightMode = "fixed" fixedHeight = 480 projection = "mercator" center = "10,50" zoom = 4 legend = false'
    const data = 'data { "FRA" = 9 "DEU" = 7 } regions { }'
    const longText = 'A long text that takes several lines on a narrow screen. '.repeat(3)
    const outOfView = `annotation "BRA" { text = "${longText}" } annotation "ARG" { text = "${longText}" }`
    const inView = 'annotation "DEU" { text = "Germany" }'
    const list = page.locator('.bc-map__annotation-list')
    const plotHeight = () => page.locator('.bc-map__overlay').evaluate((overlay) => {
      const clipId = overlay.getAttribute('clip-path')!.slice('url('.length, -1)
      const plot = document.querySelector(`${clipId} rect`)!
      return Number(plot.getAttribute('height'))
    })
    const open = async (annotations: string) => {
      // Another chart in the address alone would not load the page again.
      await page.goto('about:blank')
      const source = `chart map { ${view} ${data} ${annotations} }`
      if (step === 'published') {
        await gotoRender(page, source)
      }
      else {
        await page.goto(`/#/copy?bpc64=${urlSafeB64Encode(source)}`)
      }
      await expect(page.locator(FRANCE)).toBeVisible()
    }

    await page.setViewportSize({ width: 375, height: 800 })
    await open('')
    let fullHeight = await plotHeight()
    await expect(async () => {
      const previous = fullHeight
      fullHeight = await plotHeight()
      expect(fullHeight).toBe(previous)
    }).toPass({ intervals: [500] })
    await open(outOfView)
    await expect.poll(plotHeight).toBeCloseTo(fullHeight, 0)
    await expect(list).toBeHidden()

    await open(`${outOfView} ${inView}`)
    await expect(list).toHaveText('Germany')
    const listBox = await list.boundingBox()
    await expect.poll(plotHeight).toBeCloseTo(fullHeight - listBox!.height, -1)
  })
}

test('a narrow map leaves no gap above texts too long to all fit', async ({ page }) => {
  const codes = ['FRA', 'DEU', 'ITA', 'POL', 'ESP', 'GBR', 'CHE', 'AUT', 'CZE', 'BEL', 'NLD', 'DNK']
  const notes = codes.map(code => `annotation "${code}" { text = "${code} is a country with a text that takes two lines here" }`)
  const view = 'heightMode = "fixed" fixedHeight = 480 projection = "mercator" center = "10,50" zoom = 4'
  await page.setViewportSize({ width: 375, height: 800 })
  await gotoRender(page, `chart map { ${view} data { "FRA" = 9 "DEU" = 7 } regions { } ${notes.join(' ')} }`)
  const dots = page.locator('.bc-map__annotation-ref')
  const items = page.locator('.bc-map__annotation-list > li')
  await expect(dots.first()).toBeVisible()
  await expect(async () => {
    expect(await items.count()).toBe(await dots.count())
    const gap = await page.locator('.bc-map__overlay').evaluate((overlay) => {
      const clipId = overlay.getAttribute('clip-path')!.slice('url('.length, -1)
      const plot = document.querySelector(`${clipId} rect`)!
      const matrix = (overlay as SVGGElement).getScreenCTM()!
      const bottom = matrix.f + Number(plot.getAttribute('height'))
      const list = document.querySelector('.bc-map__annotation-list')!
      return list.getBoundingClientRect().top - bottom
    })
    expect(Math.abs(gap)).toBeLessThan(20)
  }).toPass({ timeout: 10_000 })
})

test.describe('an interactive map', () => {
  const PLOT = '.bc-frame-body svg.bc-map'
  const source = 'chart map { title = "Europe" projection = "mercator" center = "10,48" zoom = 4 interactive = true marker "Paris" { at = "2.35,48.85" } }'
  const PARIS = '.bc-frame-body g.bc-map__marker'

  /** Found and measured in one go, as a redraw may replace the element in between. */
  function boxOf(page: Page, selector: string): Promise<{ x: number, y: number, width: number, height: number }> {
    return page.evaluate((target) => {
      const { x, y, width, height } = document.querySelector(target)!.getBoundingClientRect()
      return { x, y, width, height }
    }, selector)
  }

  async function widthOfFrance(page: Page): Promise<number> {
    const { width } = await boxOf(page, FRANCE)
    return width
  }

  async function centerOf(page: Page): Promise<{ x: number, y: number }> {
    await page.waitForSelector(PARIS)
    const { x, y, width, height } = await boxOf(page, PARIS)
    return { x: x + width / 2, y: y + height / 2 }
  }

  async function expectParisAt(page: Page, x: number, y: number) {
    await expect.poll(async () => Math.abs((await centerOf(page)).x - x)).toBeLessThan(2)
    await expect.poll(async () => Math.abs((await centerOf(page)).y - y)).toBeLessThan(2)
  }

  test('follows the mouse and the wheel, and scrolls the page otherwise', async ({ page }) => {
    await gotoRender(page, source)
    const start = await centerOf(page)
    await page.mouse.move(start.x, start.y)
    await page.mouse.wheel(0, -100)
    await expect(page.locator('.bc-map__hint')).toHaveText('Use ctrl + scroll to zoom')
    await expectParisAt(page, start.x, start.y)

    await page.mouse.down()
    await page.mouse.move(start.x + 60, start.y + 20, { steps: 4 })
    await page.mouse.move(start.x + 90, start.y + 40, { steps: 4 })
    await page.mouse.up()
    await expectParisAt(page, start.x + 90, start.y + 40)

    const width = await widthOfFrance(page)
    await page.mouse.wheel(0, -500)
    await expect.poll(() => widthOfFrance(page)).toBeGreaterThan(width * 1.5)
    await expectParisAt(page, start.x + 90, start.y + 40)

    await page.getByRole('button', { name: 'Reset view' }).click()
    await expectParisAt(page, start.x, start.y)
  })

  test('shows the name of a marker under the mouse, and moves with a drag that starts on it', async ({ page }) => {
    const tooltip = page.locator('.bc-tooltip', { hasText: 'Paris' })
    await gotoRender(page, source.replace('interactive = true', 'interactive = true tooltips = true'))
    const start = await centerOf(page)
    await page.mouse.move(start.x, start.y)
    await expect(tooltip).toBeVisible()

    await page.mouse.down()
    await page.mouse.move(start.x + 90, start.y + 40, { steps: 4 })
    await page.mouse.up()
    await expectParisAt(page, start.x + 90, start.y + 40)
    await page.mouse.move(0, 0)
    await expect(tooltip).toBeHidden()
  })

  test('shows the tooltip of a region larger than the view on the map', async ({ page }) => {
    const texas = '.bc-frame-body path.bc-map__region[data-region-id="48"]'
    const tooltip = page.locator('.bc-tooltip', { hasText: 'Texas: 3' })
    const expectTooltipOnMap = async () => {
      await expect(tooltip).toBeVisible()
      const map = await boxOf(page, PLOT)
      await expect.poll(async () => (await tooltip.boundingBox())!.y).toBeGreaterThan(map.y)
      const { x, y, width, height } = (await tooltip.boundingBox())!
      expect(x).toBeGreaterThanOrEqual(map.x)
      expect(x + width).toBeLessThanOrEqual(map.x + map.width)
      expect(y + height).toBeLessThanOrEqual(map.y + map.height)
    }
    await gotoRender(page, 'chart map { basemap = "us-states" interactive = true legend = false data { "Texas" = 3 "Ohio" = 1 } regions { } }')
    await page.waitForSelector(texas)
    const start = await boxOf(page, texas)
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
    await page.keyboard.down('Control')
    for (const level of [1, 2, 3]) {
      await page.mouse.wheel(0, -500)
      await expect.poll(async () => (await boxOf(page, texas)).width).toBeGreaterThan(start.width * 1.9 ** level)
    }
    await page.keyboard.up('Control')
    await page.mouse.move(start.x + start.width / 2 + 5, start.y + start.height / 2 + 5)
    await expectTooltipOnMap()

    await page.mouse.move(0, 0)
    await expect(tooltip).toBeHidden()
    await page.locator(PLOT).focus()
    await page.keyboard.press('Tab')
    await expect(page.locator(texas)).toBeFocused()
    await expectTooltipOnMap()
  })

  test('its controls keep the focus and show it', async ({ page }) => {
    await gotoRender(page, source)
    await page.waitForSelector(PARIS)
    await page.locator(PLOT).focus()
    await page.keyboard.press('Tab')
    await expect(page.locator(PARIS)).toBeFocused()
    await page.keyboard.press('Tab')
    const zoomIn = page.getByRole('button', { name: 'Zoom in' })
    await expect(zoomIn).toBeFocused()
    await page.waitForSelector(FRANCE)
    const width = await widthOfFrance(page)
    await page.keyboard.press('Enter')
    await expect.poll(() => widthOfFrance(page)).toBeGreaterThan(width * 1.5)
    await expect(zoomIn).toBeFocused()
    await expect(zoomIn.locator('rect')).toHaveCSS('stroke-width', '3px')
  })

  for (const width of [1000, 375]) {
    test(`keeps its height and the focus when the tiles and their credit appear, at ${width} px`, async ({ page }) => {
      const credit = page.locator('.bc-frame-source')
      await page.route('https://tiles.openfreemap.org/**', route => route.abort())
      await page.setViewportSize({ width, height: 900 })
      await gotoRender(page, 'chart map { title = "Keys" tiles = "light" center = "2,46" zoom = 1 interactive = true }')
      await expect(credit).toHaveText('Map: Natural Earth')
      const { height } = await boxOf(page, '.bc-frame')
      await page.locator(PLOT).evaluate(map => map.setAttribute('data-first', ''))
      await page.locator(PLOT).focus()
      for (let press = 0; press < 3; press += 1) {
        await page.keyboard.press('+')
        await page.waitForTimeout(300)
      }
      await expect(credit).toContainText('OpenFreeMap')
      await expect(page.locator(PLOT)).toBeFocused()
      await expect(page.locator(PLOT)).toHaveAttribute('data-first')
      expect((await boxOf(page, '.bc-frame')).height).toBe(height)

      await page.setViewportSize({ width: 320, height: 900 })
      await expect(page.locator(PLOT)).not.toHaveAttribute('data-first')
      await expect(page.locator(PLOT)).toBeFocused()
    })
  }

  test('keeps the focus in the editor when the tiles and their credit appear', async ({ page }) => {
    const payload = urlSafeB64Encode('chart map { title = "Keys" tiles = "light" center = "2,46" zoom = 1 }')
    await page.route('https://tiles.openfreemap.org/**', route => route.abort())
    await page.goto(`/#/copy?bpc64=${payload}`)
    await expect(page).toHaveURL(/\/visualize$/)
    const zoomIn = page.getByRole('button', { name: 'Zoom in' })
    await zoomIn.focus()
    for (let press = 0; press < 4; press += 1) {
      await page.keyboard.press('Enter')
      await page.waitForTimeout(300)
    }
    await expect(page.locator('.bc-frame-source')).toContainText('OpenFreeMap')
    await expect(zoomIn).toBeFocused()
  })

  test('follows the mouse when the list of annotations appears under it during a drag', async ({ page }) => {
    const inset = 'inset { basemap = "world-countries" size = 35 }'
    const markers = 'marker "Miami" { at = "-80.2,25.8" } marker "Denver" { at = "-105,39.7" }'
    const annotation = 'annotation "-81,28" { text = "Florida" textOffsetX = -130 textOffsetY = -60 showArrow = true }'
    const map = `chart map { legendPosition = "bottom-right" basemap = "us-states" projection = "albers-usa" interactive = true data { "California" = 5 "Texas" = 4 "Florida" = 3 "Ohio" = 6 } regions { } ${inset} ${markers} ${annotation} }`
    await page.setViewportSize({ width: 440, height: 900 })
    await page.goto(`/#/copy?bpc64=${urlSafeB64Encode(map)}`)
    await page.waitForSelector(CALIFORNIA)
    const authored = await boxOf(page, CALIFORNIA)
    await page.getByRole('button', { name: 'Zoom in' }).click()
    await expect.poll(async () => (await boxOf(page, CALIFORNIA)).width).toBeGreaterThan(authored.width * 1.9)

    const { height } = await boxOf(page, '.bc-frame')
    const plot = await boxOf(page, PLOT)
    const start = await boxOf(page, CALIFORNIA)
    const pointer = { x: plot.x + plot.width / 2, y: plot.y + plot.height / 2 }
    await page.mouse.move(pointer.x, pointer.y)
    await page.mouse.down()
    for (let step = 1; step <= 10; step += 1) {
      await page.mouse.move(pointer.x - 15 * step, pointer.y - 15 * step)
      await page.waitForTimeout(50)
    }
    await page.mouse.up()
    await expect.poll(async () => (await boxOf(page, '.bc-frame')).height).toBeGreaterThan(height)
    await expect.poll(async () => Math.abs((await boxOf(page, CALIFORNIA)).x - start.x + 150)).toBeLessThan(2)
    await expect.poll(async () => Math.abs((await boxOf(page, CALIFORNIA)).y - start.y + 150)).toBeLessThan(2)
  })

  test('follows two fingers', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ hasTouch: true, baseURL })
    const page = await context.newPage()
    await gotoRender(page, source)
    const { x, y } = await centerOf(page)
    const width = await widthOfFrance(page)
    const session = await context.newCDPSession(page)
    const fingers = (type: 'touchStart' | 'touchMove', reach: number) => {
      const touchPoints = [{ x: x - reach, y, id: 1 }, { x: x + reach, y, id: 2 }]
      return session.send('Input.dispatchTouchEvent', { type, touchPoints })
    }
    await fingers('touchStart', 20)
    for (const reach of [25, 30, 35, 40]) {
      await fingers('touchMove', reach)
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)))
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect.poll(() => widthOfFrance(page)).toBeGreaterThan(width * 1.8)
    await expectParisAt(page, x, y)
    await context.close()
  })

  test('leaves the scroll of the page to one finger', async ({ browser, baseURL }) => {
    const viewport = { width: 375, height: 667 }
    const context = await browser.newContext({ hasTouch: true, isMobile: true, baseURL, viewport })
    const page = await context.newPage()
    await gotoRender(page, source)
    await expect(page.locator('.bc-map__controls .bc-map__touch-area').first()).toHaveCSS('display', 'inline')
    await page.evaluate(() => {
      const article = document.createElement('div')
      article.style.height = '2000px'
      document.body.append(article)
    })
    const { x, y } = await centerOf(page)
    const outline = await page.locator(FRANCE).getAttribute('d')
    const session = await context.newCDPSession(page)
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    for (const distance of [30, 60, 90, 120]) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - distance }] })
    }
    await expect(page.locator('.bc-map__hint')).toHaveText('Use two fingers to move the map')
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(50)
    expect(await page.locator(FRANCE).getAttribute('d')).toBe(outline)
    await context.close()
  })
})

test('a small state can be seen and pointed at on a world map', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 })
  await gotoRender(page, 'chart map { tooltips = true data { "Singapore" = 1 "Malaysia" = 2 "Malta" = 3 "Italy" = 4 "Bahrain" = 5 "Qatar" = 6 "Saint Lucia" = 7 "Saint Vincent and the Grenadines" = 8 } regions { } }')
  for (const [id, text] of [['SGP', 'Singapore: 1'], ['MLT', 'Malta: 3'], ['BHR', 'Bahrain: 5'], ['LCA', 'Saint Lucia: 7']]) {
    const state = page.locator(`path.bc-map__region[data-region-id="${id}"]`)
    const box = (await state.boundingBox())!
    expect(box.width).toBeGreaterThanOrEqual(6)
    await state.hover()
    await expect(page.locator('.bc-tooltip', { hasText: text })).toBeVisible()
  }
})

test('the tooltip of a region goes away with its map', async ({ page }) => {
  await createMap(page, TSV)
  const nigeria = page.locator('.bc-frame-body path.bc-map__region[data-region-id="NGA"]')
  await nigeria.hover()
  const tooltip = page.locator('.bc-tooltip', { hasText: 'Nigeria: 53.9' })
  await expect(tooltip).toBeVisible()
  await page.evaluate(() => {
    location.hash = '#/new'
  })
  await expect(nigeria).toHaveCount(0)
  await expect(tooltip).toHaveCount(0)
})

test('relief is shaded by the browser itself', async ({ page }) => {
  const picture = await page.screenshot()
  await page.route('https://s3.amazonaws.com/elevation-tiles-prod/**', route => route.fulfill({
    contentType: 'image/png',
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: picture,
  }))
  await gotoRender(page, 'chart map { basemap = "none" relief = true scaleBar = true center = "7.03,45.09" zoom = 11 }')
  const image = page.locator('.bc-frame-body g.bc-map__relief image').first()
  await expect(image).toHaveAttribute('href', /^data:image\/png;base64,/)
  await expect(page.locator('.bc-frame-body .bc-map__notice')).toHaveCount(0)
  await expect(page.locator('.bc-frame-body g.bc-map__scale-bar text')).toHaveText('5 km')
})

test('a visit to the data step keeps the colors of a single named column', async ({ page }) => {
  const step = (name: string) => page.locator('.navigation-stepper-tabs__step', { hasText: name })
  const encoded = urlSafeB64Encode('chart map { data { series = "Rate" "France" = 5 "Japan" = 7 } regions { value = "Rate" } }')
  await page.goto(`/#/copy?bpc64=${encoded}`)
  await expect(page.locator(FRANCE)).toBeVisible()
  const fill = await fillOf(page)

  await step('Data').click()
  await expect(page.locator(FRANCE)).toHaveCount(0)
  await step('Visualize').click()
  await expect(page.locator(FRANCE)).toHaveAttribute('fill', String(fill))
  await expect(page.locator('.bc-frame-body .bc-map__notice')).toHaveCount(0)
})

test('a map comes back once its number format is complete', async ({ page }) => {
  const source = (format: string) => `chart map { data { series = "Rate" "France" = 0.5 "Japan" = 0.5 } regions { value = "Rate" numberFormat = "${format}" } }`
  const legend = page.locator('.bc-frame-body .bc-map__legend')
  const replaceSource = async (format: string) => {
    await page.locator('.cm-content').click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.insertText(source(format))
  }
  await page.goto(`/#/copy?bpc64=${urlSafeB64Encode(source('.2f'))}`)
  await expect(page.locator(FRANCE)).toBeVisible()
  await page.locator('.chart-edit-toolbar [aria-label="View options"]').click()
  await page.locator('.canvas-view-picker').getByText('Split', { exact: true }).click()

  await replaceSource('.')
  await expect(legend).toContainText('0.5')
  await expect(legend).not.toContainText('0.50')
  await expect(page.locator(FRANCE)).toBeVisible()
  await replaceSource('.0%')
  await expect(legend).toContainText('50%')

  const savedCharts = () => page.evaluate(() => Object.values(localStorage).join())
  await expect.poll(savedCharts).toContain('numberFormat = ".0%"')
  await page.reload()
  await expect(legend).toContainText('50%')
})

test('every step stays open for a map of background tiles only', async ({ page }) => {
  const step = (name: string) => page.locator('.navigation-stepper-tabs__step', { hasText: name })
  await page.route('https://tiles.openfreemap.org/**', route => route.abort())
  const encoded = urlSafeB64Encode('chart map { basemap = "none" tiles = "light" center = "2.355,48.88" zoom = 14 }')
  await page.goto(`/#/copy?bpc64=${encoded}`)
  await expect(page.locator('.bc-frame-body .bc-map__notice')).toHaveText('Detailed basemap unavailableReload the page to try again')
  await step('Export').click()
  await expect(page).toHaveURL(/\/export$/)
})

test('every step stays open for a map without data', async ({ page }) => {
  const marker = page.locator('.bc-frame-body g.bc-map__marker')
  const step = (name: string) => page.locator('.navigation-stepper-tabs__step', { hasText: name })
  const encoded = urlSafeB64Encode('chart map { marker "Paris" { at = "2.35,48.85" } }')
  await page.goto(`/#/copy?bpc64=${encoded}`)
  await expect(marker).toHaveCount(1)
  await page.reload()
  await expect(marker).toHaveCount(1)
  await expect(page.locator('.scene-timeline-item svg g.bc-map__marker')).toHaveCount(1)

  await step('Data').click()
  await expect(page).toHaveURL(/\/data$/)
  await step('Visualize').click()
  await expect(marker).toHaveCount(1)
  await step('Export').click()
  await expect(page).toHaveURL(/\/export$/)

  await page.goto('/#/new')
  await expect(step('Visualize')).toHaveAttribute('aria-disabled', 'true')
})

test('start a map without data, then pin a place to see its streets', async ({ page }) => {
  const step = (name: string) => page.locator('.navigation-stepper-tabs__step', { hasText: name })
  const place = { type: 'Feature', properties: { name: 'Port of Beirut' }, geometry: { type: 'Point', coordinates: [35.5189, 33.9033] } }
  await page.route('https://tiles.openfreemap.org/**', route => route.abort())
  await page.route('https://photon.komoot.io/**', route => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' },
    json: { type: 'FeatureCollection', features: [place] },
  }))
  await page.goto('/#/new')
  await page.getByRole('button', { name: 'Start a map without data' }).click()
  await expect(page).toHaveURL(/\/visualize$/)
  await expect(page.locator(FRANCE)).toBeVisible()
  await expect(step('Export')).not.toHaveAttribute('aria-disabled', 'true')

  await page.locator('[aria-label="Layers"]').click()
  await expect(page.locator('.map-layer-list')).toBeVisible()
  await expect(page.locator('.map-layer-row')).toHaveCount(0)
  await page.getByRole('button', { name: 'Add marker' }).click()
  await page.getByRole('searchbox', { name: 'Search a place' }).fill('Port of Beirut')
  await page.locator('.map-place-search__results__item__place').click()
  await expect(page.locator('.bc-frame-body g.bc-map__marker')).toHaveCount(1)
  await expect(page.locator('.bc-frame-source')).toContainText('OpenFreeMap')

  await page.locator('.chart-edit-toolbar [aria-label="View options"]').click()
  await page.locator('.canvas-view-picker').getByText('BPC', { exact: true }).click()
  const code = page.locator('.cm-content')
  await expect(code).toContainText('center = "35.5189,33.9033"')
  await expect(code).toContainText('zoom = "14"')
  await expect(code).not.toContainText('regions')
  await expect(code).not.toContainText('data {')
})

test('a map without data keeps its markers when it is started again from the data step', async ({ page }) => {
  const marker = page.locator('.bc-frame-body g.bc-map__marker')
  const encoded = urlSafeB64Encode('chart map { marker "Paris" { at = "2.35,48.85" } }')
  await page.goto(`/#/copy?bpc64=${encoded}`)
  await expect(marker).toHaveCount(1)
  await page.locator('.navigation-stepper-tabs__step', { hasText: 'Data' }).click()
  await page.getByRole('button', { name: 'Start a map without data' }).click()
  await expect(page).toHaveURL(/\/visualize$/)
  await expect(page.locator(FRANCE)).toBeVisible()
  await expect(marker).toHaveCount(1)
})

test('switch to US states and to a searched country',async ({ page }) => {
  await createMap(page, TSV)
  await page.locator('[aria-label="Layers"]').click()
  const section = page.locator('.map-basemap-section')
  const browser = page.locator('.map-basemap-browser')

  await section.getByRole('button', { name: 'Change' }).click()
  await browser.getByRole('button', { name: 'US states', exact: true }).click()
  await expect(browser).toBeHidden()
  await expect(page.locator(CALIFORNIA)).toBeVisible()
  await expect(section).toContainText('US states')

  await section.getByRole('button', { name: 'Change' }).click()
  await browser.getByRole('searchbox').fill('France')
  await browser.getByRole('button', { name: 'France, level 1' }).click()
  await expect(page.locator(CALIFORNIA)).toHaveCount(0)
  const region = page.locator('.bc-frame-body path.bc-map__region').first()
  const notice = page.locator('.bc-frame-body .bc-map__notice').filter({ hasText: 'Could not load' })
  await expect(region.or(notice).first()).toBeVisible({ timeout: 30_000 })
})

test('a basemap that fails to load can be tried again, from the map or from the panel', async ({ page }) => {
  const WORLD_FILE = '**/world-countries.json'
  const map = page.locator('.bc-frame-body')
  const failure = page.locator('.map-basemap-failure')
  const thumbnail = page.locator('.scene-timeline-item, .scene-list-item').locator('path[data-region-id="FRA"]').first()
  await page.route(WORLD_FILE, route => route.abort())
  const encoded = urlSafeB64Encode('chart map { regions { } data { series = "Rate" "France" = 1 "Japan" = 2 } }')
  await page.goto(`/#/copy?bpc64=${encoded}`)
  await expect(map.locator('.bc-map__notice')).toHaveText('Could not load the map "World countries"')
  await page.locator('[aria-label="Layers"]').click()
  await expect(failure).toBeVisible()

  await map.getByRole('button', { name: 'Try again' }).click()
  await expect(failure).toBeVisible()
  await failure.getByRole('button', { name: 'Choose another basemap' }).click()
  await expect(page.locator('.map-basemap-browser')).toBeVisible()
  await expect(page.locator('.modal:focus, .modal :focus')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(page.locator('.map-basemap-browser')).toBeHidden()

  await page.unroute(WORLD_FILE)
  await failure.getByRole('button', { name: 'Try again' }).click()
  await expect(page.locator(FRANCE)).toBeVisible()
  await expect(failure).toHaveCount(0)
  await expect(thumbnail).toBeAttached()
})

test('a new map of US states opens its basemap in one click', async ({ page }) => {
  await createMap(page, 'State\tRate\nCalifornia\t5.1\nTexas\t4.2\nGeorgia\t3.4\nOhio\t4.8')
  const offer = page.getByRole('button', { name: 'Use US states' })
  await expect(offer).toBeInViewport({ ratio: 1 })
  await offer.click()
  await expect(page.locator(CALIFORNIA)).toBeVisible()
  await expect(page.locator(CALIFORNIA)).not.toHaveClass(/bc-map__region--no-data/)
  await expect(offer).toHaveCount(0)
})

test('the basemap of county codes is offered in view when Map is the last card', async ({ page }) => {
  await createMap(page, 'County\tRate\n06037\t5.1\n17031\t4.2\n48201\t3.4')
  const offer = page.getByRole('button', { name: 'Use US counties' })
  await expect(offer).toBeInViewport({ ratio: 1 })
})

test('upload a basemap and keep it after a reload', async ({ page }) => {
  await createMap(page, TSV)
  await page.locator('[aria-label="Layers"]').click()
  await page.locator('.map-basemap-section').getByRole('button', { name: 'Change' }).click()
  const square = [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]]
  const districts = { type: 'Feature', properties: { name: 'France' }, geometry: { type: 'Polygon', coordinates: square } }
  await page.locator('.map-basemap-upload input[type="file"]').setInputFiles({
    name: 'my districts.geojson',
    mimeType: 'application/geo+json',
    buffer: Buffer.from(JSON.stringify(districts)),
  })
  await expect(page.locator('.map-basemap-upload__result')).toContainText('1 region')
  await expect(page.locator('.bc-frame-body path.bc-map__region')).toHaveCount(1)

  await page.reload()
  await expect(page.locator('.bc-frame-body path.bc-map__region')).toHaveCount(1)
})

test('fix an unmatched row', async ({ page }) => {
  await createMap(page, TSV.replace('France', 'Frnc'))
  await page.locator('[aria-label="Layers"]').click()
  const section = page.locator('.map-match-section')
  await expect(page.locator(FRANCE)).toHaveClass(/bc-map__region--no-data/)
  await expect(section).toContainText('2 of 3 rows matched by name')

  const row = section.locator('.map-match-unmatched-item', { hasText: 'Frnc' })
  await row.getByRole('button', { name: 'Rename Frnc to France', exact: true }).click()
  await expect(section).toContainText('All 3 rows matched by name')
  await expect(row).toHaveCount(0)
  await expect(page.locator(FRANCE)).not.toHaveClass(/bc-map__region--no-data/)

  await page.reload()
  await expect(page.locator(FRANCE)).not.toHaveClass(/bc-map__region--no-data/)
})

test('leave an unmatched row off the map', async ({ page }) => {
  await createMap(page, `${TSV}\nAtlantis\t60`)
  await page.locator('[aria-label="Layers"]').click()
  const section = page.locator('.map-match-section')
  const notice = page.locator('.bc-frame-body .bc-map__notice')
  await expect(notice).toHaveText('1 row not matched: Atlantis')

  await section.getByRole('button', { name: 'Leave Atlantis off the map' }).click()
  await expect(section).toContainText('All 3 rows matched by name')
  await expect(notice).toHaveCount(0)

  await page.reload()
  await expect(page.locator(FRANCE)).toBeVisible()
  await expect(notice).toHaveCount(0)
})

test('combine regions and symbols', async ({ page }) => {
  await createMap(page, WIDE_TSV)
  await page.locator('[aria-label="Layers"]').click()
  const rateFill = await fillOf(page)
  await page.getByRole('button', { name: 'Add layer' }).click()
  await page.getByRole('menuitem', { name: 'Symbols' }).click()
  await page.locator('#map-symbols-size').selectOption('Total')
  await expect(page.locator('.bc-frame-body .bc-map__symbol')).toHaveCount(3)
  expect(await fillOf(page)).toBe(rateFill)

  await page.locator('.chart-edit-toolbar [aria-label="View options"]').click()
  await page.locator('.canvas-view-picker').getByText('BPC', { exact: true }).click()
  await expect(page.locator('.cm-content')).toContainText('regions {')
  await expect(page.locator('.cm-content')).toContainText('symbols {')
})

test('large symbols leave the legends and the map in sight', async ({ page }) => {
  await createMap(page, WIDE_TSV)
  await page.locator('[aria-label="Layers"]').click()
  await page.getByRole('button', { name: 'Add layer' }).click()
  await page.getByRole('menuitem', { name: 'Symbols' }).click()
  await page.locator('#map-symbols-size').selectOption('Total')
  await page.locator('#map-symbols-max-size').fill('100')
  await page.locator('#map-symbols-color').selectOption('Rate')

  // In one call, so that the map cannot be drawn again between the two measures.
  const legendTop = () => page.evaluate(() => {
    const canvas = document.querySelector('.bc-frame-body svg.bc-map')?.getBoundingClientRect()
    const legend = document.querySelector('.bc-frame-body .bc-map__legend')?.getBoundingClientRect()
    const isDrawn = canvas && legend && legend.height > 0
    return isDrawn ? legend.top - canvas.top : -1
  })
  for (const shape of ['Circle', 'Spike']) {
    await page.locator('.map-symbols-shape').getByRole('button', { name: shape }).click()
    await expect(page.locator('.bc-frame-body .bc-map__symbol')).toHaveCount(3)
    await expect.poll(legendTop).toBeGreaterThanOrEqual(0)
  }

  await page.locator('.chart-edit-toolbar [aria-label="View options"]').click()
  await page.locator('.canvas-view-picker').getByText('Split', { exact: true }).click()
  await expect(page.locator('.cm-content')).toBeVisible()
  await expect.poll(legendTop).toBeGreaterThanOrEqual(0)
})

test('the keyboard focus stays in the layer list', async ({ page }) => {
  await createMap(page, WIDE_TSV)
  await page.locator('[aria-label="Layers"]').click()
  const row = (name: string) => page.locator('.map-layer-row').getByRole('button', { name, exact: true })
  await page.getByRole('button', { name: 'Add layer' }).press('Enter')
  await page.getByRole('menuitem', { name: 'Line' }).press('Enter')
  await expect(page.getByRole('menuitem', { name: 'Line' })).toBeHidden()
  await expect(row('Line')).toBeFocused()

  await row('Remove Line').press('Enter')
  await expect(row('Regions')).toBeFocused()
  await row('Remove Regions').press('Enter')
  await expect(page.getByRole('button', { name: 'Add layer' })).toBeFocused()
})

async function addLongNamedArea(page: Page) {
  await page.getByRole('button', { name: 'Add layer' }).click()
  await page.getByRole('menuitem', { name: 'Highlighted area' }).click()
  await page.locator('#map-shape-target').selectOption('United States of America')
}

async function expectRemoveButtonInList(page: Page) {
  const remove = page.getByRole('button', { name: 'Remove Highlighted area: United States of America' })
  const button = await remove.boundingBox()
  const list = await page.locator('.map-layer-list').boundingBox()
  expect(button!.x + button!.width).toBeLessThanOrEqual(list!.x + list!.width + 1)
}

test('a long layer name leaves its buttons in the row', async ({ page }) => {
  await createMap(page, WIDE_TSV)
  await page.locator('[aria-label="Layers"]').click()
  await addLongNamedArea(page)
  await expectRemoveButtonInList(page)
})

test('add a layer on a narrow screen', async ({ page }) => {
  await createMap(page, WIDE_TSV)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Edit panel' }).click()
  const drawer = page.locator('.layout-bottom-drawer')
  await drawer.getByText('Layers', { exact: true }).click()
  await drawer.getByRole('button', { name: 'Add layer' }).click()
  await page.getByRole('menuitem', { name: 'Line' }).click()
  await expect(drawer.locator('.map-layer-row')).toHaveText(['Regions', 'Line'])
  await addLongNamedArea(page)
  await expectRemoveButtonInList(page)
})

test('Escape closes the add menu before the drawer', async ({ page }) => {
  await createMap(page, WIDE_TSV)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Edit panel' }).click()
  const drawer = page.locator('.layout-bottom-drawer')
  await drawer.getByText('Layers', { exact: true }).click()
  await drawer.getByRole('button', { name: 'Add layer' }).click()
  const line = page.getByRole('menuitem', { name: 'Line' })
  await expect(line).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(line).toBeHidden()
  // A drawer that closes stays visible for the length of its transition.
  await drawer.evaluate(element => Promise.all(element.getAnimations().map(({ finished }) => finished)))
  await expect(drawer).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(drawer).toBeHidden()
})

test('region settings redraw the map and survive the data step', async ({ page }) => {
  await createMap(page, WIDE_TSV)
  await page.locator('[aria-label="Layers"]').click()
  await expect(page.locator('#map-regions-value')).toHaveValue('Rate')
  const rateFill = await fillOf(page)
  await page.locator('#map-regions-value').selectOption('Total')
  await expect.poll(() => fillOf(page)).not.toBe(rateFill)

  await page.locator('.navigation-stepper-tabs__step', { hasText: 'Data' }).click()
  await page.locator('.navigation-stepper-tabs__step', { hasText: 'Visualize' }).click()
  await expect(page.locator(FRANCE)).toBeVisible()
  await expect(page.locator('#map-regions-value')).toHaveValue('Total')
})

test('add a marker by search, then drag it', async ({ page }) => {
  const coordinates = [2.3514992, 48.8566101]
  const place = { type: 'Feature', properties: { name: 'Paris', country: 'France' }, geometry: { type: 'Point', coordinates } }
  await page.route('https://photon.komoot.io/**', route => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' },
    json: { type: 'FeatureCollection', features: [place] },
  }))
  await createMap(page, TSV)
  await page.locator('[aria-label="Layers"]').click()
  await page.getByRole('button', { name: 'Add marker' }).click()
  await page.getByRole('searchbox', { name: 'Search a place' }).fill('Paris')
  await page.locator('.map-place-search__results__item__place').click()
  const marker = page.locator('.bc-frame-body g.bc-map__marker')
  await expect(marker).toHaveCount(1)

  const start = (await marker.boundingBox())!
  const x = start.x + start.width / 2
  const y = start.y + start.height / 2
  const movedBy = async () => Math.round((await marker.boundingBox())!.x - start.x)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 50, y, { steps: 5 })
  await page.mouse.up()
  await expect.poll(movedBy).toBe(50)
  await page.keyboard.press('Shift+ArrowLeft')
  await expect.poll(movedBy).toBe(40)

  await page.locator('.chart-edit-toolbar [aria-label="View options"]').click()
  await page.locator('.canvas-view-picker').getByText('BPC', { exact: true }).click()
  await expect(page.locator('.cm-content')).toContainText('marker "Paris" {')
  await expect(page.locator('.cm-content')).not.toContainText('2.3515,48.85661')
})

test('drag a marker of an interactive map by its label without moving the map', async ({ page }) => {
  const encoded = urlSafeB64Encode('chart map { projection = "mercator" center = "10,48" zoom = 4 interactive = true marker "Paris" { at = "2.35,48.85" style = "text" } }')
  await page.goto(`/#/copy?bpc64=${encoded}`)
  await page.locator('[aria-label="Layers"]').click()
  const label = page.locator('.bc-frame-body .bc-map__marker-labels text')
  await expect(label).toHaveText('Paris')
  const start = (await label.boundingBox())!
  const france = await page.locator(FRANCE).boundingBox()
  await label.hover()
  await page.mouse.down()
  await page.mouse.move(start.x + 60, start.y + 40, { steps: 5 })
  await page.mouse.up()
  await expect.poll(async () => (await label.boundingBox())!.x - start.x).toBeGreaterThan(20)
  expect(await page.locator(FRANCE).boundingBox()).toEqual(france)
})

for (const interactive of [false, true]) {
  test(`drag a marker with a finger, on ${interactive ? 'an interactive' : 'a static'} map`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ hasTouch: true, baseURL, viewport: { width: 375, height: 800 } })
    const page = await context.newPage()
    const session = await context.newCDPSession(page)
    const encoded = urlSafeB64Encode(`chart map { projection = "mercator" center = "10,48" zoom = 3 interactive = ${interactive} marker "Paris" { at = "2.35,48.85" } }`)
    await page.goto(`/#/copy?bpc64=${encoded}`)
    const marker = page.locator('.bc-frame-body g.bc-map__marker')
    await expect(page.locator('.preview-chart--draggable')).toBeVisible()
    await expect(page.locator(FRANCE)).toBeVisible()
    await expect(marker).toHaveCount(1)

    const start = (await marker.boundingBox())!
    const x = start.x + start.width / 2
    const y = start.y + start.height / 2
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    for (const share of [0.2, 0.4, 0.6, 0.8, 1]) {
      const finger = { x: x + 48 * share, y: y + 36 * share }
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [finger] })
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect.poll(async () => Math.round((await marker.boundingBox())!.x - start.x)).toBe(48)
    await expect.poll(async () => Math.round((await marker.boundingBox())!.y - start.y)).toBe(36)
    await context.close()
  })
}

test('two scenes with different views', async ({ page }) => {
  await createMap(page, TSV)
  const setView = page.getByRole('button', { name: 'Set this view for the scene' })
  const start = await widthOf(page)
  await page.locator('.button-add').click()
  await page.getByRole('button', { name: 'Zoom in' }).click()
  await setView.click()
  await expect(setView).toBeHidden()
  await expect.poll(() => widthOf(page)).not.toBe(start)
  await page.locator('.button-add').click()
  await expect(page.locator('.scene-timeline-item')).toHaveCount(3)

  await page.locator('.scene-timeline-item').first().click()
  await expect.poll(() => widthOf(page)).toBe(start)
  await page.locator('.scene-timeline [aria-label="Play"]').click()
  await expect(page.getByRole('button', { name: 'Zoom in' })).toBeHidden()
  await expect.poll(() => widthOf(page), { timeout: 10_000 }).not.toBe(start)
  await expect(page.getByRole('button', { name: 'Zoom in' })).toBeVisible({ timeout: 15_000 })

  await page.locator('.chart-edit-toolbar [aria-label="View options"]').click()
  await page.locator('.canvas-view-picker').getByText('BPC', { exact: true }).click()
  const [chart, first, second] = (await page.locator('.cm-content').innerText()).split(/\bscene \{/)
  expect(first).toMatch(/center = "[-\d.]+,[-\d.]+"\s+zoom = "[\d.]+"/)
  expect(chart + second).not.toMatch(/center = "[-\d]|zoom = "\d/)
  expect(chart).not.toContain('interactive = true')
})

test('a view saved after a visit to Data changes only the scene being edited', async ({ page }) => {
  await createMap(page, TSV)
  await page.locator('.button-add').click()
  await page.locator('.navigation-stepper-tabs__step', { hasText: 'Data' }).click()
  await expect(page.locator('.data-check-table')).toBeVisible()
  await page.locator('.navigation-stepper-tabs__step', { hasText: 'Visualize' }).click()
  await expect(page.locator('.scene-timeline-item').nth(1)).toHaveClass(/scene-timeline-item--active/)

  const setView = page.getByRole('button', { name: 'Set this view for the scene' })
  await page.getByRole('button', { name: 'Zoom in' }).click()
  await setView.click()
  await expect(setView).toBeHidden()
  await page.locator('.chart-edit-toolbar [aria-label="View options"]').click()
  await page.locator('.canvas-view-picker').getByText('BPC', { exact: true }).click()
  const [chart, scene] = (await page.locator('.cm-content').innerText()).split(/\bscene \{/)
  expect(scene).toMatch(/zoom = "[\d.]+"/)
  expect(chart).not.toMatch(/center = "[-\d]|zoom = "\d/)
})

test('a map does not jump when a scene removes its legend', async ({ page }) => {
  await gotoRender(page, `chart map {
    center = "5,45"
    zoom = 3
    data { series = "A" "FRA" = 10 "DEU" = 30 }
    symbols { size = "A" }
    scene "Next" { center = "10,35" zoom = 3.5 symbols { visible = false } }
  }`)
  await expect(page.locator('.bc-map__legend__size')).toHaveCount(1)
  const tops = await page.locator('.bc-frame').first().evaluate(async (_, france) => {
    const topOf = () => document.querySelector(france)!.getBoundingClientRect().top
    const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve))
    const before = topOf()
    const map = document.querySelector('svg.bc-map')
    document.querySelector<HTMLElement>('[aria-label="Next scene"]')!.click()
    while (document.querySelector('svg.bc-map') === map) {
      await nextFrame()
    }
    await nextFrame()
    const first = topOf()
    await new Promise(resolve => setTimeout(resolve, 1500))
    return { before, first, last: topOf() }
  }, FRANCE)
  await expect(page.locator('.bc-map__legend__size')).toHaveCount(0)
  expect(Math.abs(tops.last - tops.before)).toBeGreaterThan(10)
  expect(Math.abs(tops.first - tops.before)).toBeLessThan(5)
})

test('undo and redo the view of a scene', async ({ page }) => {
  await createMap(page, TSV)
  const setView = page.getByRole('button', { name: 'Set this view for the scene' })
  const start = await widthOf(page)
  await page.locator('.button-add').click()
  await page.getByRole('button', { name: 'Zoom in' }).click()
  await setView.click()
  await expect(setView).toBeHidden()
  await expect.poll(() => widthOf(page)).not.toBe(start)

  await page.locator('.chart-edit-toolbar [aria-label="Undo"]').click()
  await expect.poll(() => widthOf(page)).toBe(start)
  await page.locator('.chart-edit-toolbar [aria-label="Redo"]').click()
  await expect(page.locator(FRANCE)).toBeVisible()
  await expect.poll(() => widthOf(page)).not.toBe(start)
})

test('place a marker by a tap on a narrow screen', async ({ page }) => {
  await createMap(page, TSV)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Edit panel' }).click()
  const drawer = page.locator('.layout-bottom-drawer')
  await drawer.getByText('Layers', { exact: true }).click()
  await drawer.getByRole('button', { name: 'Add marker' }).click()
  await drawer.getByRole('button', { name: 'Place on map' }).click()
  await expect(drawer).toBeHidden()
  const hint = page.locator('.preview-placing-hint')
  await expect(hint).toContainText('Click the map to place the marker')
  const map = (await page.locator('.bc-frame-body svg.bc-map').boundingBox())!
  await page.mouse.click(map.x + map.width / 2, map.y + map.height / 2)
  await expect(hint).toBeHidden()
  await expect(page.locator('.bc-frame-body g.bc-map__marker')).toHaveCount(1)
})

test('the whole chart can be scrolled above the bottom bar of a phone', async ({ page }) => {
  await createMap(page, TSV)
  await page.setViewportSize({ width: 390, height: 664 })
  const dock = page.locator('.layout-narrow-dock')
  await expect(dock).toBeVisible()
  await page.locator('.chart-edit-panel__canvas').evaluate((canvas) => {
    canvas.scrollTop = canvas.scrollHeight
  })
  const dockTop = (await dock.boundingBox())!.y
  await expect.poll(async () => {
    const card = (await page.locator('.chart-card').boundingBox())!
    return card.y + card.height
  }).toBeLessThanOrEqual(dockTop)
})

test('the prompt to place a marker is in sight on a phone', async ({ browser, baseURL }) => {
  const viewport = { width: 390, height: 664 }
  const context = await browser.newContext({ hasTouch: true, isMobile: true, baseURL, viewport })
  const page = await context.newPage()
  const encoded = urlSafeB64Encode('chart map { projection = "mercator" marker "Paris" { at = "2.35,48.85" } }')
  await page.goto(`/#/copy?bpc64=${encoded}`)
  await expect(page.locator(FRANCE)).toBeVisible()
  await page.getByRole('button', { name: 'Edit panel' }).click()
  const drawer = page.locator('.layout-bottom-drawer')
  await drawer.getByText('Layers', { exact: true }).click()
  await drawer.getByRole('button', { name: 'Add marker' }).click()
  await drawer.getByRole('button', { name: 'Place on map' }).click()
  await expect(drawer).toBeHidden()

  const hint = page.locator('.preview-placing-hint')
  const cancel = hint.getByRole('button', { name: 'Cancel' })
  await expect(hint).toContainText('Tap the map to place the marker')
  const dockTop = (await page.locator('.layout-narrow-dock').boundingBox())!.y
  const hintBox = (await hint.boundingBox())!
  expect(hintBox.y).toBeGreaterThan(0)
  expect(hintBox.y + hintBox.height).toBeLessThanOrEqual(dockTop)
  await cancel.tap()
  await expect(hint).toBeHidden()
  await context.close()
})
