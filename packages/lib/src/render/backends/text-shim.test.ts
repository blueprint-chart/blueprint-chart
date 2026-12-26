import { describe, it, expect } from 'vitest'
import { JSDOM } from 'jsdom'
import { installTextShim } from './text-shim'

describe('installTextShim', () => {
  it('makes SVG text elements report a realistic, non-zero width', () => {
    const dom = new JSDOM('<!DOCTYPE html><svg><text>Hello</text></svg>')
    installTextShim(dom.window as unknown as Parameters<typeof installTextShim>[0])
    const text = dom.window.document.querySelector('text') as unknown as { textContent: string | null, getComputedTextLength: () => number }
    text.textContent = 'Hello'
    expect(text.getComputedTextLength()).toBeGreaterThan(0)
    dom.window.close()
  })

  it('boxes a text where it stands, line by line', () => {
    const dom = new JSDOM('<!DOCTYPE html><svg><text x="100" y="50" font-size="10px"></text></svg>')
    installTextShim(dom.window as unknown as Parameters<typeof installTextShim>[0])
    const text = dom.window.document.querySelector('text') as unknown as SVGTextElement
    text.textContent = 'Hello'
    const line = text.getBBox()
    expect(line).toMatchObject({ x: 100, y: 40, height: 10 })
    text.setAttribute('text-anchor', 'end')
    expect(text.getBBox().x).toBe(100 - line.width)
    text.setAttribute('text-anchor', 'middle')
    expect(text.getBBox().x).toBe(100 - line.width / 2)

    text.innerHTML = '<tspan x="100" dy="0">Hello</tspan><tspan x="100" dy="1.2em">Hello</tspan>'
    expect(text.getBBox()).toMatchObject({ x: 100 - line.width / 2, y: 40, width: line.width, height: 22 })
    dom.window.close()
  })
})
