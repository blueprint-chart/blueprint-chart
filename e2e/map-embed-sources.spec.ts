import { readFileSync } from 'node:fs'
import { test, expect } from '@playwright/test'

const RUNTIME = readFileSync(new URL('../packages/lib/dist/lib/lib.iife.js', import.meta.url))
const COUNTRIES = readFileSync(new URL('../packages/lib/geo/world-countries.json', import.meta.url))
const MAP = 'chart map { basemap = "world-countries" }'
const SOURCES = JSON.stringify({ assetBase: 'https://maps.test/geo/' })

test('a script-tag embed asks for its map files where the page says', async ({ page, baseURL }) => {
  const mapFiles: string[] = []
  await page.route('**/world-countries.json', (route) => {
    mapFiles.push(route.request().url())
    const headers = { 'access-control-allow-origin': '*' }
    return route.fulfill({ contentType: 'application/json', headers, body: COUNTRIES })
  })
  await page.route('**/embed-runtime.js', route => route.fulfill({ contentType: 'text/javascript', body: RUNTIME }))
  const body = `<!doctype html><body data-map-sources='${SOURCES}'><script type="application/blueprint-chart">${MAP}</script><script src="/embed-runtime.js"></script>`
  await page.route('**/embed-host', route => route.fulfill({ contentType: 'text/html', body }))
  await page.goto(`${baseURL}/embed-host`)
  await expect(page.frameLocator('iframe').locator('[data-region-id="FRA"]').first()).toBeVisible()
  expect(mapFiles).toEqual(['https://maps.test/geo/world-countries.json'])
})
