import * as d3 from 'd3'

let clipCounter = 0
const containerClipIds = new WeakMap<Element, Map<string, string>>()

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

export function ensureClipPath(
  svg: SVGSVGElement,
  container: Element,
  key: string,
  shape: ClipRect | ClipOutline,
): string {
  let perContainer = containerClipIds.get(container)
  if (!perContainer) {
    perContainer = new Map()
    containerClipIds.set(container, perContainer)
  }
  let id = perContainer.get(key)
  if (!id) {
    id = `bc-clip-${++clipCounter}`
    perContainer.set(key, id)
  }
  const defs = d3.select(svg).select<SVGDefsElement>('defs').empty()
    ? d3.select(svg).append<SVGDefsElement>('defs')
    : d3.select(svg).select<SVGDefsElement>('defs')
  const existing = defs.select<SVGClipPathElement>(`#${id}`)
  const clipPath = existing.empty() ? defs.append('clipPath').attr('id', id) : existing
  drawClipShape(clipPath, shape)
  return id
}
