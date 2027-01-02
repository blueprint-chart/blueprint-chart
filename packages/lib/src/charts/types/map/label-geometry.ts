import type { Bounds, LabelBox, LabelledMark, LabelSize, Line, Point } from './label-types'

export function widen({ x, y, width, height }: LabelBox, gap: number): LabelBox {
  return { x: x - gap, y, width: width + gap * 2, height }
}

/** `gap` widens the second box on both sides. */
export function overlaps(a: LabelBox, b: LabelBox, gap = 0): boolean {
  const isAcross = a.x < b.x + b.width + gap && b.x - gap < a.x + a.width
  const isDown = a.y < b.y + b.height && b.y < a.y + a.height
  return isAcross && isDown
}

export function contains({ x, y, width, height }: LabelBox, [px, py]: Point, gap = 0): boolean {
  return px > x - gap && px < x + width + gap && py > y && py < y + height
}

/** The part of the way from `start` to `end` that lies between `low` and `high`, as ratios. */
function ratiosBetween(start: number, end: number, low: number, high: number): [number, number] {
  const length = end - start
  if (length === 0) {
    const isInside = start > low && start < high
    return isInside ? [0, 1] : [1, 0]
  }
  const first = (low - start) / length
  const second = (high - start) / length
  return first < second ? [first, second] : [second, first]
}

/** The part of a line inside a box, as ratios. The first is not below the second when the line stays out. */
function ratiosInside([[x1, y1], [x2, y2]]: Line, { x, y, width, height }: LabelBox): [number, number] {
  const [left, right] = ratiosBetween(x1, x2, x, x + width)
  const [top, bottom] = ratiosBetween(y1, y2, y, y + height)
  return [Math.max(left, top, 0), Math.min(right, bottom, 1)]
}

/** `gap` widens the box on both sides. */
export function crosses(line: Line, box: LabelBox, gap = 0): boolean {
  const [[x1, y1], [x2, y2]] = line
  const { x, y, width, height } = box
  const isAside = Math.max(x1, x2) <= x - gap || Math.min(x1, x2) >= x + width + gap
  // Most lines are far from most boxes.
  if (isAside || Math.max(y1, y2) <= y || Math.min(y1, y2) >= y + height) {
    return false
  }
  const [enter, leave] = ratiosInside(line, widen(box, gap))
  return enter < leave
}

/** On which side of a line a point is: positive, negative or zero. */
function sideOf([[x1, y1], [x2, y2]]: Line, [x, y]: Point): number {
  return Math.sign((x2 - x1) * (y - y1) - (y2 - y1) * (x - x1))
}

export function areCrossing(a: Line, b: Line): boolean {
  const isAcrossB = sideOf(b, a[0]) !== sideOf(b, a[1])
  const isAcrossA = sideOf(a, b[0]) !== sideOf(a, b[1])
  return isAcrossA && isAcrossB
}

/** Where a line has to end to stay out of a box. Undefined when it starts inside. */
export function endBefore(line: Line, box: LabelBox): Point | undefined {
  const [[x1, y1], [x2, y2]] = line
  if (!crosses(line, box)) {
    return [x2, y2]
  }
  const [enter] = ratiosInside(line, box)
  return enter > 0 ? [x1 + (x2 - x1) * enter, y1 + (y2 - y1) * enter] : undefined
}

function boxGap(a: LabelBox, b: LabelBox): number {
  const across = Math.max(a.x - b.x - b.width, 0, b.x - a.x - a.width)
  const down = Math.max(a.y - b.y - b.height, 0, b.y - a.y - a.height)
  return Math.hypot(across, down)
}

/** A line has to leave the boxes that surround its anchor. */
export function runsInto(line: Line, box: LabelBox, gap = 0): boolean {
  return !contains(box, line[0], gap) && crosses(line, box, gap)
}

export function pointToBox([px, py]: Point, { x, y, width, height }: LabelBox): number {
  const across = Math.max(x - px, 0, px - x - width)
  const down = Math.max(y - py, 0, py - y - height)
  return Math.hypot(across, down)
}

/** The mark of what is drawn as a box. */
export function boxMark(box: LabelBox): LabelledMark {
  const { x, y, width, height } = box
  return {
    x: x + width / 2,
    y: y + height / 2,
    reach: Math.hypot(width, height) / 2,
    gapTo: other => boxGap(box, other),
    isCrossedBy: line => runsInto(line, box),
  }
}

export function isWithin({ x, y, width, height }: LabelBox, bounds: Bounds): boolean {
  return x >= 0 && y >= 0 && x + width <= bounds.width && y + height <= bounds.height
}

export function moveBy([x, y]: Point, [dx, dy]: Point, distance: number): Point {
  const length = Math.hypot(dx, dy) || 1
  return [x + dx / length * distance, y + dy / length * distance]
}

/** The label touches the point by the side or the corner that faces it. */
export function boxAt([x, y]: Point, [dx, dy]: Point, { width, height }: LabelSize): LabelBox {
  return {
    x: x + (dx - 1) / 2 * width,
    y: y + (dy - 1) / 2 * height,
    width,
    height,
  }
}

export function shiftWithin(start: number, size: number, limit: number): number {
  const latest = Math.max(0, limit - size)
  const inside = Math.min(Math.max(start, 0), latest)
  return inside - start
}

export function overlapArea(a: LabelBox, b: LabelBox): number {
  const across = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const down = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  return Math.max(0, across) * Math.max(0, down)
}
