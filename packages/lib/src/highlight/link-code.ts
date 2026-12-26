const SVG_NS = 'http://www.w3.org/2000/svg'
const GAP = 12
const INSET = 10

interface Point {
  x: number
  y: number
}

function round(value: number): number {
  return Number(value.toFixed(1))
}

function lineText(codeEl: Element, line: number): Element | null {
  const rows = codeEl.querySelectorAll('.bc-code__body__line')
  const text = rows[line - 1]?.querySelector('.bc-code__body__line__text')
  return text?.textContent ? text : null
}

function markFor(chartEl: Element, label: string): Element | null {
  const marks = Array.from(chartEl.querySelectorAll('[data-label]'))
  return marks.find(mark => mark.getAttribute('data-label') === label) ?? null
}

function commonAncestor(codeEl: Element, chartEl: Element): Element | null {
  let host = codeEl.parentElement
  while (host && !host.contains(chartEl)) {
    host = host.parentElement
  }
  return host
}

function lineEnd(text: Element, origin: DOMRect): Point {
  const box = text.getBoundingClientRect()
  const x = box.right + GAP - origin.left
  const y = box.top + box.height / 2 - origin.top
  return { x: round(x), y: round(y) }
}

function markStart(mark: Element, origin: DOMRect): Point {
  const box = mark.getBoundingClientRect()
  const inset = Math.min(INSET, box.width / 2)
  const x = box.left + inset - origin.left
  const y = box.top + box.height / 2 - origin.top
  return { x: round(x), y: round(y) }
}

export function linkCodeToChart(codeEl: Element, chartEl: Element, line: number, label: string): SVGSVGElement | null {
  const text = lineText(codeEl, line)
  const mark = markFor(chartEl, label)
  const host = commonAncestor(codeEl, chartEl)
  if (!text || !mark || !host) {
    return null
  }
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('class', 'bc-code-link')
  host.append(svg)
  const origin = svg.getBoundingClientRect()
  const start = lineEnd(text, origin)
  const end = markStart(mark, origin)
  const middle = round((start.x + end.x) / 2)
  const d = `M${start.x},${start.y} C${middle},${start.y} ${middle},${end.y} ${end.x},${end.y}`
  svg.innerHTML = `<path class="bc-code-link__path" d="${d}"/><circle class="bc-code-link__dot" cx="${end.x}" cy="${end.y}" r="6"/>`
  return svg
}
