import { test, expect } from '@playwright/test'
import { urlSafeB64Encode } from './support/bpc64'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))

const STOCK_SAMPLE = readFileSync(
  resolve(__dirname, '../packages/lib/src/samples/stock-price-area.bpc'),
  'utf-8',
)

test.describe('/#/copy?bpc64= deep-link', () => {
  test('decodes a BPC payload, hydrates a session, and lands on /edit/<id>/visualize', async ({ page }) => {
    const encoded = urlSafeB64Encode(STOCK_SAMPLE)
    await page.goto(`/#/copy?bpc64=${encoded}`)

    // URL should settle on /#/edit/<sessionId>/visualize.
    await page.waitForURL(/#\/edit\/[a-zA-Z0-9]{11}\/visualize$/)
    expect(page.url()).toMatch(/#\/edit\/[a-zA-Z0-9]{11}\/visualize$/)

    // The hydrated chart's title should be rendered.
    await expect(page.locator('text=The US national debt has more than tripled since 2008').first()).toBeVisible()
  })

  test('redirects to homepage when the bpc64 query param is missing', async ({ page }) => {
    await page.goto('/#/copy')
    await page.waitForURL(/#\/$/)
    await expect(page.locator('.landing-hero__inner__text__h1')).toBeVisible()
  })

  test('redirects to homepage when payload is not valid base64', async ({ page }) => {
    // `!@` are outside the base64 alphabet (even after url-safe substitution).
    await page.goto('/#/copy?bpc64=not!base64@@')
    await page.waitForURL(/#\/$/)
    await expect(page.locator('.landing-hero__inner__text__h1')).toBeVisible()
  })

  test('opens code that does not parse with its error shown', async ({ page }) => {
    const code = 'chart map {\n  title = "Broken map"\n  region { }\n}'
    const error = 'Unknown block `region`. Did you mean `regions`?'
    await page.goto(`/#/copy?bpc64=${urlSafeB64Encode(code)}`)
    await page.waitForURL(/#\/edit\/[a-zA-Z0-9]{11}\/visualize$/)
    const editor = page.locator('.cm-content')
    await expect(editor).toContainText('region { }')
    await expect(page.getByText(error)).toBeVisible()

    await page.reload()
    await expect(editor).toContainText('region { }')
    await expect(page.getByText(error)).toBeVisible()
  })

  test('keeps the error readable in dark mode, clear of the purge button', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('bc-theme', JSON.stringify({ theme: 'dark' })))
    await page.goto(`/#/copy?bpc64=${urlSafeB64Encode('chart map {\n  region { }\n}')}`)
    const error = page.locator('.cm-panel-lint [aria-selected]')
    await expect(error).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-bs-theme', 'dark')
    await expect(error).not.toHaveCSS('background-color', 'rgb(221, 221, 221)')

    const errorBox = (await error.boundingBox())!
    const purgeBox = (await page.locator('.chart-edit-dsl__purge').boundingBox())!
    expect(errorBox.x + errorBox.width).toBeLessThanOrEqual(purgeBox.x)
  })

  test('keeps code that does not parse when the author looks at the other views', async ({ page }) => {
    const code = 'chart map {\n  title = "Broken map"\n  region { }\n}'
    await page.goto(`/#/copy?bpc64=${urlSafeB64Encode(code)}`)
    const editor = page.locator('.cm-content')
    await expect(editor).toContainText('region { }')

    await page.locator('.chart-edit-toolbar [aria-label="View options"]').click()
    await page.locator('.canvas-view-picker').getByText('Chart', { exact: true }).click()
    await expect(editor).toHaveCount(0)
    await page.locator('.navigation-stepper-tabs__step', { hasText: 'Data' }).click()
    await page.waitForURL(/\/data$/)
    await page.locator('.navigation-stepper-tabs__step', { hasText: 'Visualize' }).click()
    await page.waitForURL(/\/visualize$/)
    await expect(editor).toContainText('region { }')
    await page.reload()
    await expect(editor).toContainText('region { }')
  })

  test('shows and keeps the code of a broken chart opened from the code of another chart', async ({ page }) => {
    const code = 'chart map {\n  title = "Broken map"\n  region { }\n}'
    const readStoredCode = (id: string) => page.evaluate(key => localStorage.getItem(key), `blueprint-chart:${id}`)
    const editor = page.locator('.cm-content')
    await page.goto(`/#/copy?bpc64=${urlSafeB64Encode(code)}`)
    await expect(editor).toContainText('region { }')
    const [, , brokenId] = new URL(page.url()).hash.split('/')

    await page.goto(`/#/copy?bpc64=${urlSafeB64Encode(STOCK_SAMPLE)}`)
    await expect(editor).toContainText('The US national debt')
    await page.evaluate((id) => {
      location.hash = `#/edit/${id}/visualize`
    }, brokenId)
    await expect(editor).toContainText('region { }')
    await expect(page.getByText('Unknown block `region`')).toBeVisible()

    await editor.press('ControlOrMeta+End')
    await page.keyboard.type(' // more')
    await expect.poll(() => readStoredCode(brokenId)).toBe(`${code} // more`)
  })

  test('offers no options while the code does not parse', async ({ page }) => {
    const code = 'chart map {\n  title = "Broken map"\n  region { }\n}'
    await page.goto(`/#/copy?bpc64=${urlSafeB64Encode(code)}`)
    await expect(page.locator('.cm-content')).toContainText('region { }')

    await page.locator('.chart-edit-toolbar [aria-label="View options"]').click()
    await page.locator('.canvas-view-picker').getByText('Split', { exact: true }).click()
    await expect(page.locator('.chart-edit-panel__canvas')).toBeVisible()
    await expect(page.locator('.panel-docked')).toHaveCount(0)
    await expect(page.locator('.floating-scene-timeline')).toHaveCount(0)

    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.locator('.panel-open-button')).toBeDisabled()
  })

  test('draws the chart once its code is fixed',async ({ page }) => {
    const code = 'chart bar-vertical {\n  title = "Fixed chart"\n  data {\n    "A" = 1\n  }\n  serie "x" { }\n}'
    await page.goto(`/#/copy?bpc64=${urlSafeB64Encode(code)}`)
    const editor = page.locator('.cm-content')
    await expect(editor).toContainText('serie "x"')
    await editor.fill('chart bar-vertical {\n  title = "Fixed chart"\n  data {\n    "A" = 1\n  }\n}')
    await expect(page.getByText('Unknown block')).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => {
      const id = location.hash.split('/')[2]
      return localStorage.getItem(`blueprint-chart:${id}`)
    })).not.toContain('serie "x"')
    await page.reload()
    await expect(page.locator('text=Fixed chart').first()).toBeVisible()
  })
})
