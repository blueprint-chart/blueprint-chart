import { test, expect, type Page } from '@playwright/test'

const TSV = 'Country\tLife expectancy\nFrance\t82.5\nJapan\t84.8\nNigeria\t53.9'
const WIDE_TSV = 'Country\tRate\tTotal\nFrance\t82.5\t1\nJapan\t84.8\t50\nNigeria\t53.9\t99'
const FRANCE = '.bc-frame-body path.bc-map__region[data-region-id="FRA"]'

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

test('new map from pasted data', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await createMap(page, TSV)
  await expect(page.locator('.bc-map__legend__item')).not.toHaveCount(0)
  await expect(page.locator('.bc-frame-body .bc-map__notice')).toHaveText('')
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

test('region settings redraw the map and survive the data step', async ({ page }) => {
  await createMap(page, WIDE_TSV)
  await page.locator('[aria-label="Style"]').click()
  await expect(page.locator('#map-regions-value')).toHaveValue('Rate')
  const rateFill = await fillOf(page)
  await page.locator('#map-regions-value').selectOption('Total')
  await expect.poll(() => fillOf(page)).not.toBe(rateFill)

  await page.locator('.navigation-stepper-tabs__step', { hasText: 'Data' }).click()
  await page.locator('.navigation-stepper-tabs__step', { hasText: 'Visualize' }).click()
  await expect(page.locator(FRANCE)).toBeVisible()
  await expect(page.locator('#map-regions-value')).toHaveValue('Total')
})
