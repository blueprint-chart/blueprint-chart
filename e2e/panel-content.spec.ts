import { test, expect, type Page } from '@playwright/test'

const NARROW = { width: 375, height: 800 }
const WIDE = { width: 2000, height: 1000 }

const goToStep = (page: Page, step: string) => page.locator('.navigation-stepper-tabs__step', { hasText: step }).click()
const panelTitle = (page: Page) => page.locator('.layout-panel__header__title')
const railButton = (page: Page, label: string) => page.locator('.navigation-icon-rail').getByLabel(label, { exact: true })

async function loadChart(page: Page) {
  await page.goto('/#/new')
  await page.locator('textarea').fill('Label,Value\nA,10\nB,20\nC,30')
  await page.locator('button', { hasText: 'Load data' }).click()
  await goToStep(page, 'Visualize')
}

test('the docked panel shows a section after a narrow window is widened', async ({ page }) => {
  await page.setViewportSize(NARROW)
  await loadChart(page)
  await page.reload()
  await expect(page.locator('.panel-open-button')).toBeVisible()
  await page.setViewportSize(WIDE)
  await expect(panelTitle(page)).toHaveText('Chart Type')
})

test('the docked panel keeps the section of the open drawer', async ({ page }) => {
  await page.setViewportSize(NARROW)
  await loadChart(page)
  await page.locator('.panel-open-button').click()
  await page.locator('.panel-tab-bar__tab', { hasText: 'Text' }).click()
  await page.setViewportSize(WIDE)
  await expect(panelTitle(page)).toHaveText('Text')
})

test('the Visualize step shows a section after a panel was opened on the Export step', async ({ page }) => {
  await page.setViewportSize(WIDE)
  await loadChart(page)
  await railButton(page, 'Text').click()
  await page.locator('.layout-panel__header button').last().click()
  await expect(panelTitle(page)).toHaveCount(0)
  await goToStep(page, 'Export')
  await railButton(page, 'Download').click()
  await expect(panelTitle(page)).toHaveText('Download')
  await goToStep(page, 'Visualize')
  await expect(panelTitle(page)).toHaveText('Text')
})

test('the Export panel shows a section after a narrow window is widened', async ({ page }) => {
  await page.setViewportSize(NARROW)
  await loadChart(page)
  await goToStep(page, 'Export')
  await expect(page.locator('.panel-open-button')).toBeVisible()
  await page.setViewportSize(WIDE)
  await expect(panelTitle(page)).toHaveText('Embed')
})

test('the active icon opens the closed Export panel', async ({ page }) => {
  await page.setViewportSize(WIDE)
  await loadChart(page)
  await goToStep(page, 'Export')
  await railButton(page, 'Download').click()
  await railButton(page, 'Close panel').click()
  await expect(panelTitle(page)).toHaveCount(0)
  await railButton(page, 'Download').click()
  await expect(panelTitle(page)).toHaveText('Download')
})
