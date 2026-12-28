import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { CHART_CSS } from './chart-css'

const CHART_SCSS = readFileSync(join(import.meta.dirname, '../charts/chart.scss'), 'utf8')
const FRAMED_SCSS = readFileSync(join(import.meta.dirname, '../charts/themes/blueprint-framed.scss'), 'utf8')
const OUTSIDE_LIGHT_SECTION = ':not([data-bs-theme="dark"] [data-bs-theme="light"] *)'

function declarationsOf(css: string, selector: string): string[] {
  const [, block = ''] = css.split(`\n${selector} {`)
  const [body] = block.split('}')
  const lines = body.split('\n').map(line => line.trim())
  return lines.filter(Boolean)
}

describe('CHART_CSS blueprint-bold theme', () => {
  it('is light/dark responsive: adds no canvas override in light mode', () => {
    // The only blueprint-bold rule is dark-scoped; light mode inherits the
    // default white canvas. So there is no unscoped (light) rule.
    expect(CHART_CSS).not.toMatch(/\n\.bc-frame\.bc-theme-blueprint-bold[^{]*\{/)
  })

  it('renders on a black brand canvas in dark mode (overriding the base dark frame default)', () => {
    expect(CHART_CSS).toMatch(/\[data-bs-theme="dark"\]\s*\.bc-frame\.bc-theme-blueprint-bold[^{]*\{[^}]*--bc-frame-bg:\s*#000000/)
  })

  it('uses white-family grid, axis and text colours on the dark canvas', () => {
    expect(CHART_CSS).toMatch(/\[data-bs-theme="dark"\]\s*\.bc-frame\.bc-theme-blueprint-bold[^{]*\{[^}]*--bc-grid-color:\s*rgba\(255, ?255, ?255/)
    expect(CHART_CSS).toMatch(/\[data-bs-theme="dark"\]\s*\.bc-frame\.bc-theme-blueprint-bold[^{]*\{[^}]*--bc-text-color:\s*rgba\(255, ?255, ?255/)
  })

  it('qualifies the dark selector with .bc-frame so it outranks the base dark frame default', () => {
    expect(CHART_CSS).toContain('.bc-frame.bc-theme-blueprint-bold')
  })

  it('stops the dark overrides at a light section nested in a dark page', () => {
    expect(CHART_CSS).toContain('[data-bs-theme="dark"] .bc-frame.bc-theme-blueprint-bold:not([data-bs-theme="dark"] [data-bs-theme="light"] *)')
  })
})

describe('CHART_CSS map emphasis', () => {
  it('dims the marks left out, and only fades them when motion is welcome', () => {
    expect(CHART_CSS).toMatch(/\.bc-map--dimmed\s*\{[^}]*opacity:\s*0\.25/)
    expect(CHART_CSS).toMatch(/@media \(prefers-reduced-motion: no-preference\)\s*\{\s*\.bc-map \[data-emphasis-id\]\s*\{[^}]*opacity 150ms/)
  })
})

describe('CHART_CSS frame text colour', () => {
  it('ties .bc-frame color to --bc-text-color so currentColor value labels follow the theme', () => {
    expect(CHART_CSS).toMatch(/\.bc-frame\s*\{[^}]*\bcolor:\s*var\(--bc-text-color/)
  })
})

describe('CHART_CSS bc-theme-dark (#65)', () => {
  it('gives the bc-theme-dark class toHtml() emits a matching rule', () => {
    expect(CHART_CSS).toMatch(/\.bc-frame\.bc-theme-dark\s*\{[^}]*--bc-frame-bg:\s*#1c1c1c/)
    expect(CHART_CSS).toMatch(/\.bc-frame\.bc-theme-dark\s*\{[^}]*--bc-text-color:\s*rgba\(255, ?255, ?255/)
  })
})

describe('CHART_CSS constrained-height layout (#66)', () => {
  it('carries the frame rule that makes heightMode work', () => {
    expect(CHART_CSS).toMatch(/\.bc-frame--constrained\s*\{[^}]*position:\s*relative/)
    expect(CHART_CSS).toMatch(/\.bc-frame--constrained\s*\{[^}]*overflow:\s*hidden/)
  })

  it('pins the body over the full frame', () => {
    expect(CHART_CSS).toMatch(/\.bc-frame--constrained\s+\.bc-frame-body\s*\{[^}]*position:\s*absolute/)
    expect(CHART_CSS).toMatch(/\.bc-frame--constrained\s+\.bc-frame-body\s*\{[^}]*inset:\s*0/)
  })

  it('floats the header, note and footer above the body', () => {
    expect(CHART_CSS).toMatch(/\.bc-frame--constrained\s+\.bc-frame-header\s*\{[^}]*z-index:\s*1/)
    expect(CHART_CSS).toMatch(/\.bc-frame--constrained\s+\.bc-frame-footer\s*\{[^}]*z-index:\s*1/)
    expect(CHART_CSS).toMatch(/\.bc-frame--constrained\s+\.bc-frame-note\s*\{[^}]*z-index:\s*1/)
  })
})

describe.each([['CHART_CSS', CHART_CSS], ['chart.scss', CHART_SCSS]])('%s space under the title', (_, css) => {
  it('keeps a gap between the header and the plot', () => {
    expect(css).toMatch(/\n\.bc-frame-header\s*\{[^}]*padding:[^;]*var\(--bc-frame-header-padding-bottom, 0\.5rem\)/)
  })

  it('does not take the line height of the page', () => {
    expect(css).toMatch(/\n\.bc-frame-title\s*\{[^}]*line-height:\s*1\.2;/)
  })
})

describe('CHART_CSS blueprint-framed theme', () => {
  it('does not add a margin to the gap of the header', () => {
    expect(CHART_CSS).not.toMatch(/--bc-frame-header-margin-bottom:/)
  })

  it('has the dark footer and borders of the editor styles', () => {
    const selector = `[data-bs-theme="dark"] .bc-theme-blueprint-framed${OUTSIDE_LIGHT_SECTION}`
    const declarations = declarationsOf(CHART_CSS, selector)
    expect(declarations).toContain('--bc-frame-footer-bg: #1c1c1c;')
    expect(declarations).toEqual(declarationsOf(FRAMED_SCSS, selector))
  })

  it('keeps the dark text and background out of a light section of a dark page', () => {
    const declarations = declarationsOf(CHART_CSS, `[data-bs-theme="dark"] .bc-frame${OUTSIDE_LIGHT_SECTION}`)
    expect(declarations).toContain('--bc-text-color: rgba(255, 255, 255, 0.9);')
  })
})
