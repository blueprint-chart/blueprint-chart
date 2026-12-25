import * as d3 from 'd3'

let idCounter = 0
const idsByContainer = new WeakMap<Element, Map<string, string>>()

export interface ClipRect {
  x: number
  y: number
  width: number
  height: number
}

export interface ClipOutline {
  d: string
}

function drawClipShape(clipPath: d3.Selection<SVGClipPathElement, unknown, null, undefined>, shape: ClipRect | ClipOutline): void {
  const tag = 'd' in shape ? 'path' : 'rect'
  const element = clipPath.selectAll<SVGElement, null>(tag).data([null]).join(tag)
  for (const [name, value] of Object.entries(shape)) {
    element.attr(name, value)
  }
}

/** Unique in the page, and the same each time the container is rendered. */
export function containerId(container: Element, key: string, prefix: string): string {
  let perContainer = idsByContainer.get(container)
  if (!perContainer) {
    perContainer = new Map()
    idsByContainer.set(container, perContainer)
  }
  let id = perContainer.get(key)
  if (!id) {
    id = `${prefix}-${++idCounter}`
    perContainer.set(key, id)
  }
  return id
}

export function ensureClipPath(
  svg: SVGSVGElement,
  container: Element,
  key: string,
  shape: ClipRect | ClipOutline,
): string {
  const id = containerId(container, key, 'bc-clip')
  const defs = d3.select(svg).select<SVGDefsElement>('defs').empty()
    ? d3.select(svg).append<SVGDefsElement>('defs')
    : d3.select(svg).select<SVGDefsElement>('defs')
  const existing = defs.select<SVGClipPathElement>(`#${id}`)
  const clipPath = existing.empty() ? defs.append('clipPath').attr('id', id) : existing
  drawClipShape(clipPath, shape)
  return id
}
