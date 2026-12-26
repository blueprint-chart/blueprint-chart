import { it, expect } from 'vitest'
import { linkCodeToChart } from './link-code'
import { renderCode } from './render-code'

const SOURCE = 'chart bar-horizontal {\n  highlight "India"\n}'

const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect
const stub = (el: Element, box: DOMRect) => {
  el.getBoundingClientRect = () => box
}

let stage: HTMLElement
let code: HTMLElement
let chart: HTMLElement

const mount = (label = 'India', width = 80) => {
  stage = document.createElement('div')
  stage.innerHTML = `<div id="code">${renderCode({ file: 'a', source: SOURCE })}</div><div id="chart"><svg><rect class="bc-bar" data-label='${label}'></rect></svg></div>`
  document.body.replaceChildren(stage)
  code = stage.querySelector('#code')!
  chart = stage.querySelector('#chart')!
  stub(code.querySelectorAll('.bc-code__body__line__text')[1], rect(100, 200, 200, 30))
  stub(chart.querySelector('rect')!, rect(600, 340, width, 20))
}

it('draws from the end of the line to the start of the bar', () => {
  mount()
  const svg = linkCodeToChart(code, chart, 2, 'India')!
  expect(svg.querySelector('path')!.getAttribute('d')).toBe('M312,215 C461,215 461,350 610,350')
  expect(svg.querySelector('circle')!.getAttribute('cx')).toBe('610')
})

it('mounts on the common ancestor', () => {
  mount()
  expect(linkCodeToChart(code, chart, 2, 'India')!.parentElement).toBe(stage)
})

it('keeps the dot inside a tiny bar', () => {
  mount('India', 6)
  expect(linkCodeToChart(code, chart, 2, 'India')!.querySelector('circle')!.getAttribute('cx')).toBe('603')
})

it('finds labels with quotes and brackets', () => {
  mount('Côte d"Ivoire [2023]')
  expect(linkCodeToChart(code, chart, 2, 'Côte d"Ivoire [2023]')).not.toBeNull()
})

it('returns null and draws nothing for an unknown label or line', () => {
  mount()
  expect(linkCodeToChart(code, chart, 2, 'Peru')).toBeNull()
  expect(linkCodeToChart(code, chart, 9, 'India')).toBeNull()
  expect(stage.querySelector('.bc-code-link')).toBeNull()
})

it('returns null on a morph frame', () => {
  mount()
  code.innerHTML = renderCode({ file: 'a', source: SOURCE, previous: 'chart bar-horizontal {\n}' })
  expect(linkCodeToChart(code, chart, 2, 'India')).toBeNull()
})
