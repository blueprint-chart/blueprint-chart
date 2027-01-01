import { readFileSync } from 'node:fs'
import { test, expect, type Page } from '@playwright/test'

const RUNTIME = readFileSync(new URL('../packages/lib/dist/lib/lib.iife.js', import.meta.url))
const MAP_RUNTIME = readFileSync(new URL('../packages/lib/dist/lib/lib.maps.iife.js', import.meta.url))
const COUNTRIES = readFileSync(new URL('../packages/lib/geo/world-countries.json', import.meta.url))
const BAR = 'chart bar-vertical { data { "A" = 10 "B" = 20 } }'
const MAP = 'chart map { basemap = "world-countries" }'
const SOURCES = JSON.stringify({ assetBase: 'https://maps.test/geo/' })
const CHART_SELECTOR = '.bc-frame-body svg'
const FRANCE_SELECTOR = '[data-region-id="FRA"]'

async function openEmbed(page: Page, baseURL: string, dsl: string, hasMapRuntime = true): Promise<string[]> {
  const files: string[] = []
  await page.route('**/world-countries.json', (route) => {
    files.push(route.request().url())
    const headers = { 'access-control-allow-origin': '*' }
    return route.fulfill({ contentType: 'application/json', headers, body: COUNTRIES })
  })
  await page.route('**/vendor/lib.iife.js', route => route.fulfill({ contentType: 'text/javascript', body: RUNTIME }))
  await page.route('**/vendor/lib.maps.iife.js', (route) => {
    files.push('lib.maps.iife.js')
    return hasMapRuntime ? route.fulfill({ contentType: 'text/javascript', body: MAP_RUNTIME }) : route.fulfill({ status: 404 })
  })
  const body = `<!doctype html><body data-map-sources='${SOURCES}'><script type="application/blueprint-chart">${dsl}</script><script src="/vendor/lib.iife.js"></script>`
  await page.route('**/embed-host', route => route.fulfill({ contentType: 'text/html', body }))
  await page.goto(`${baseURL}/embed-host`)
  return files
}

test('a script-tag embed asks for its map files where the page says', async ({ page, baseURL }) => {
  const files = await openEmbed(page, baseURL!, MAP)
  await expect(page.frameLocator('iframe').locator(FRANCE_SELECTOR).first()).toBeVisible()
  expect(files).toEqual(['lib.maps.iife.js', 'https://maps.test/geo/world-countries.json'])
})

test('a script-tag embed without a map loads no map code', async ({ page, baseURL }) => {
  const files = await openEmbed(page, baseURL!, BAR)
  await expect(page.frameLocator('iframe').locator(CHART_SELECTOR)).toBeVisible()
  expect(files).toEqual([])
})

test('a script-tag embed names the file it misses to draw a map', async ({ page, baseURL }) => {
  await openEmbed(page, baseURL!, MAP, false)
  await expect(page.frameLocator('iframe').locator('body')).toContainText('Maps need the file lib.maps.iife.js')
})
