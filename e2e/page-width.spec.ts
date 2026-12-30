import { readFileSync } from 'node:fs'
import { test, expect, type Locator, type Page } from '@playwright/test'
import { urlSafeB64Encode } from './support/bpc64'

const RUNTIME = readFileSync(new URL('../packages/lib/dist/lib/lib.iife.js', import.meta.url))
const BAR = 'chart bar-vertical { title = "Bars" data { "A" = 10 "B" = 20 } }'
const WIDE_BAR = BAR.replace('data', 'sizing = "fixed" fixedWidth = 900 data')
const MAX_WIDTH_BAR = BAR.replace('data', 'sizing = "max-width" maxWidth = 600 data')
const RATIO_BAR = BAR.replace('data', 'heightMode = "aspect-ratio" aspectRatio = "16:9" data')
const LONG_TITLE = 'A title long enough to need several lines on a narrow screen'
const LONG_TITLE_BAR = BAR.replace('Bars', LONG_TITLE)
const LIGHT_BAR = BAR.replace('data', 'allowDarkMode = false data')
const SCENES = BAR.replace(/}$/, 'scene "One" { title = "First" } scene "Two" { title = "Second" } }')

const NARROWED = [
  { name: 'article', preview: 'article', dsl: BAR },
  { name: 'article with a maximum chart width', preview: 'article', dsl: MAX_WIDTH_BAR },
  { name: 'card', preview: 'card', dsl: BAR },
  { name: 'card with a maximum chart width', preview: 'card', dsl: MAX_WIDTH_BAR },
]

/** Infinite while a redraw replaces the element, which has no box once removed. */
async function widthOf(element: Locator): Promise<number> {
  const box = await element.boundingBox()
  return box?.width ?? Infinity
}

async function openEmbed(page: Page, baseURL: string, dsl: string) {
  await page.setViewportSize({ width: 900, height: 800 })
  await page.route('**/embed-runtime.js', route => route.fulfill({ contentType: 'text/javascript', body: RUNTIME }))
  const body = `<!doctype html><body><script type="application/blueprint-chart">${dsl}</script><script src="/embed-runtime.js"></script>`
  await page.route('**/embed-host', route => route.fulfill({ contentType: 'text/html', body }))
  await page.goto(`${baseURL}/embed-host`)
  const frame = page.frameLocator('iframe')
  await expect(frame.locator('.bc-frame-body svg')).toBeVisible()
  return frame
}

async function openExport(page: Page, dsl: string) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`/#/copy?bpc64=${urlSafeB64Encode(dsl)}`)
  await page.locator('.navigation-stepper-tabs__step', { hasText: 'Export' }).click()
  await expect(page).toHaveURL(/\/export$/)
  await expect(page.locator('.export-article__column .bc-frame-body svg')).toBeVisible()
}

test('a script-tag embed follows the width of the page and stays on its scene', async ({ page, baseURL }) => {
  const frame = await openEmbed(page, baseURL!, SCENES)
  const next = frame.getByRole('button', { name: 'Next scene' })
  await next.click()
  await next.click()
  await expect(frame.locator('.bc-frame-title')).toHaveText('Second')
  await page.setViewportSize({ width: 375, height: 800 })
  const svg = frame.locator('.bc-frame-body svg')
  await expect.poll(() => widthOf(svg)).toBeLessThanOrEqual(375)
  await expect(frame.locator('.bc-frame-title')).toHaveText('Second')
  await expect(next).toBeVisible()
})

async function heightOf(element: Locator): Promise<number> {
  const box = await element.boundingBox()
  return box!.height
}

test('a script-tag embed gets as short as a chart with a ratio', async ({ page, baseURL }) => {
  const frame = await openEmbed(page, baseURL!, RATIO_BAR)
  const chart = frame.locator('#chart')
  const blankSpace = async () => {
    const frameHeight = await heightOf(page.locator('iframe'))
    const chartHeight = await heightOf(chart)
    return Math.abs(frameHeight - chartHeight)
  }
  await expect.poll(blankSpace).toBeLessThanOrEqual(1)
  await page.setViewportSize({ width: 375, height: 800 })
  await expect.poll(() => widthOf(chart)).toBeLessThanOrEqual(375)
  await expect.poll(blankSpace).toBeLessThanOrEqual(1)
})

test('a script-tag embed gets short again once the page is wide again', async ({ page, baseURL }) => {
  await openEmbed(page, baseURL!, LONG_TITLE_BAR)
  const iframe = page.locator('iframe')
  await expect.poll(() => heightOf(iframe)).toBeGreaterThan(200)
  const start = await heightOf(iframe)
  await page.setViewportSize({ width: 375, height: 800 })
  await expect.poll(() => heightOf(iframe)).toBeGreaterThan(start)
  await page.setViewportSize({ width: 900, height: 800 })
  await expect.poll(() => heightOf(iframe)).toBe(start)
})

test('a script-tag embed without dark mode stays light in a dark page', async ({ page, baseURL }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  const frame = await openEmbed(page, baseURL!, LIGHT_BAR)
  await expect(frame.locator('.bc-frame')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
})

for (const { name, preview, dsl } of NARROWED) {
  test(`the export page has no cut content once narrowed: ${name}`, async ({ page }) => {
    await page.addInitScript(value => localStorage.setItem('blueprint-chart:export-preview-context', value), preview)
    await openExport(page, dsl)
    await expect(page.locator('.export-article--bare')).toHaveCount(preview === 'card' ? 1 : 0)
    await page.setViewportSize({ width: 375, height: 900 })
    const canvas = page.locator('.export-panel__canvas')
    const overflow = () => canvas.evaluate(({ scrollWidth, clientWidth }) => scrollWidth - clientWidth)
    await expect.poll(overflow).toBe(0)
    const svg = page.locator('.export-article__column .bc-frame-body svg')
    await expect.poll(() => widthOf(svg)).toBeLessThanOrEqual(375)
  })
}

test('the article still grows around a chart with a large fixed width', async ({ page }) => {
  await openExport(page, WIDE_BAR)
  const card = page.locator('.export-panel__canvas__card')
  const column = page.locator('.export-article__column')
  expect(await widthOf(card)).toBe(900)
  expect(await widthOf(column)).toBeGreaterThanOrEqual(900)
})
