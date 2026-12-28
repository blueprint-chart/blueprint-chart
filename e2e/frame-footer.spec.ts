import { test, expect, type Locator, type Page } from '@playwright/test'
import { CHART_CSS } from '../packages/lib/src/runtime/chart-css'
import { gotoRender } from './support/render'

const SHORT_SOURCE = 'WHO'
const LONG_SOURCE = 'World Health Organization report'

const chart = (source: string) => `chart bar-vertical {
  title = "Footer"
  byline = "Jane Doe"
  source = "${source}"
  data { "A" = 10 "B" = 20 }
}`

const embed = (source: string, sectionTheme = 'dark') => `<!doctype html>
<html data-bs-theme="dark">
<head><style>${CHART_CSS}</style></head>
<body><div data-bs-theme="${sectionTheme}"><div class="bc-frame bc-theme-blueprint-framed">
  <div class="bc-frame-header"><h3 class="bc-frame-title">Footer</h3></div>
  <div class="bc-frame-footer">
    <div class="bc-frame-footer-left" style="display: flex; flex-wrap: wrap; gap: 0.25rem 0.75rem">
      <span class="bc-frame-byline">Jane Doe</span>
      <span class="bc-frame-source"><span class="bc-frame-source-prefix">Source: </span>${source}</span>
    </div>
  </div>
</div></div></body></html>`

const surfaces = [
  { name: 'editor', open: (page: Page, source: string) => gotoRender(page, chart(source)) },
  { name: 'embed', open: (page: Page, source: string) => page.setContent(embed(source)) },
]

/** The dot answers to the pointer only where it is painted. */
function readSeparator(source: Locator) {
  return source.evaluate((item) => {
    const line = item.parentElement!.getBoundingClientRect()
    const text = item.querySelector('.bc-frame-source-prefix')!.getBoundingClientRect()
    const byline = item.previousElementSibling!.getBoundingClientRect()
    const middle = text.top + text.height / 2
    const offsets = [5, 6, 7, 8]
    const isPainted = offsets.some(offset => document.elementFromPoint(text.left - offset, middle) === item)
    return { isPainted, indent: text.left - line.left, isWrapped: text.top >= byline.bottom }
  })
}

for (const { name, open } of surfaces) {
  test(`${name}: a source line that wraps does not start with a dot`, async ({ page }) => {
    await page.setViewportSize({ width: 260, height: 800 })
    await open(page, LONG_SOURCE)
    const separator = await readSeparator(page.locator('.bc-frame-source'))
    expect(separator).toEqual({ isPainted: false, indent: 0, isWrapped: true })
  })

  test(`${name}: a dot separates the byline from a source on the same line`, async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 800 })
    await open(page, SHORT_SOURCE)
    const separator = await readSeparator(page.locator('.bc-frame-source'))
    expect(separator).toMatchObject({ isPainted: true, isWrapped: false })
  })
}

test('embed: the framed theme has a dark footer and dark lines in a dark page', async ({ page }) => {
  await page.setContent(embed(SHORT_SOURCE))
  await expect(page.locator('.bc-frame-footer')).toHaveCSS('background-color', 'rgb(28, 28, 28)')
  await expect(page.locator('.bc-frame-footer')).toHaveCSS('border-top', '1px solid rgb(51, 51, 51)')
  await expect(page.locator('.bc-frame-header')).toHaveCSS('border-bottom', '1px solid rgb(51, 51, 51)')
})

test('embed: the framed theme stays light in a light section of a dark page', async ({ page }) => {
  await page.setContent(embed(SHORT_SOURCE, 'light'))
  await expect(page.locator('.bc-frame-footer')).toHaveCSS('background-color', 'rgb(248, 248, 248)')
  await expect(page.locator('.bc-frame')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(page.locator('.bc-frame-source')).toHaveCSS('color', 'rgb(51, 51, 51)')
})
