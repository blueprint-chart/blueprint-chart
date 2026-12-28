import type { MapContext } from './context'
import { overlaps, pointToBox, type LabelBox } from './labels'
import { floatingLegendBox } from './legend'

/** What stands above the marks: the inset, and the legend when it is in a corner. */
export function coveringBoxes(ctx: MapContext): LabelBox[] {
  const legend = floatingLegendBox(ctx, ctx.noticeHeight)
  const boxes = [ctx.inset?.box, legend]
  return boxes.filter(box => box !== undefined)
}

export function isPointCovered(ctx: MapContext, point: [number, number]): boolean {
  const boxes = coveringBoxes(ctx)
  return boxes.some(box => pointToBox(point, box) === 0)
}

export function isBoxCovered(ctx: MapContext, box: LabelBox): boolean {
  const boxes = coveringBoxes(ctx)
  return boxes.some(other => overlaps(box, other))
}
