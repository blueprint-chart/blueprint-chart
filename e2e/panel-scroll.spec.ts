import { test, expect, type Locator, type Page } from '@playwright/test'

async function loadData(page: Page) {
  await page.goto('/#/new')
  await page.locator('textarea').fill('Label,Value\nA,10\nB,20\nC,30')
  await page.locator('button', { hasText: 'Load data' }).click()
}

const scrollTopOf = (area: Locator) => area.evaluate(element => element.scrollTop)

async function scrollDown(area: Locator) {
  await area.evaluate((element) => {
    element.scrollTop = 100
  })
  expect(await scrollTopOf(area)).toBeGreaterThan(0)
}

test('another section of the docked panel opens at its top', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 400 })
  await loadData(page)
  await page.locator('.navigation-stepper-tabs__step', { hasText: 'Visualize' }).click()
  await page.locator('[aria-label="Chart Type"]').click()
  const area = page.locator('.layout-panel__body')
  await scrollDown(area)

  await page.locator('[aria-label="Text"]').click()
  await expect(page.locator('.layout-panel__header__title')).toHaveText('Text')
  expect(await scrollTopOf(area)).toBe(0)
})

test('another section of the drawer opens at its top', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 500 })
  await loadData(page)
  await page.locator('.navigation-stepper-tabs__step', { hasText: 'Visualize' }).click()
  await page.locator('.panel-open-button').click()
  const area = page.locator('.layout-bottom-drawer__body')
  await scrollDown(area)

  await page.locator('.panel-tab-bar__tab', { hasText: 'Text' }).click()
  await expect(page.locator('.layout-bottom-drawer__header__title')).toHaveText('Text')
  expect(await scrollTopOf(area)).toBe(0)
})
