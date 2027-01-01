import { describe, expect, it } from 'vitest'
import { measureTextWidth } from '../../text-measure'
import type { MapContext } from './context'
import { boxMark, drawLabels, labelSize, placeLabels, pointToBox, type LabelBox, type LabelCandidate, type LabelledMark, type Line, type PlacedLabel } from './labels'

const SVG_NS = 'http://www.w3.org/2000/svg'
const BOUNDS = { width: 200, height: 100 }

function candidate(props: Partial<LabelCandidate> = {}): LabelCandidate {
  return { id: 'a', text: 'Alpha', anchor: [100, 50], priority: 1, ...props }
}

function mapContext(): MapContext {
  const overlay = document.createElementNS(SVG_NS, 'g')
  return { overlay, width: 200, height: 100 } as unknown as MapContext
}

describe('placeLabels', () => {
  it('keeps the higher-priority label when two collide', () => {
    const placed = placeLabels([
      candidate({ id: 'a', text: 'Alpha', anchor: [50, 50], priority: 1 }),
      candidate({ id: 'b', text: 'Beta', anchor: [52, 51], priority: 5 }),
    ], BOUNDS)
    expect(placed.map(label => label.id)).toEqual(['b'])
  })

  it('tries the next position before dropping', () => {
    const obstacle = { x: 101, y: 0, width: 99, height: 100 }
    const [label] = placeLabels([candidate({ positions: ['E', 'W'] })], BOUNDS, [obstacle])
    expect(label.position).toBe('W')
    expect(label.textAnchor).toBe('end')
    expect(label.x).toBeLessThan(100)
    expect(label.callout).toBeUndefined()
  })

  it('makes room for the space between letters', () => {
    const spaced = candidate({ text: 'Al\nAlpha', letterSpacing: 2 })
    const { width } = labelSize('Alpha')
    expect(labelSize(spaced.text, undefined, undefined, 2).width).toBeCloseTo(width + 10)
    expect(placeLabels([spaced], { width: width + 9, height: 100 })).toEqual([])
  })

  it('keeps a gap beside the other labels and boxes', () => {
    const { width } = labelSize('Alpha')
    const first = candidate({ anchor: [50, 50], priority: 2 })
    const second = candidate({ id: 'b', anchor: [50 + width + 5, 50] })
    const box = { x: 50 + width / 2 + 5, y: 40, width: 20, height: 20 }
    expect(placeLabels([first, second], BOUNDS)).toHaveLength(2)
    expect(placeLabels([first, { ...second, gap: 6 }], BOUNDS)).toHaveLength(1)
    expect(placeLabels([{ ...first, gap: 6 }], BOUNDS, [box])).toHaveLength(0)
  })

  it('keeps a label off the other marks, unless it is in the center', () => {
    const gapTo = ({ x, width }: LabelBox) => Math.max(110 - x - width, 0)
    const marks = [{ x: 110, y: 50, reach: 0, gapTo, slideOff: () => 0, isCrossedBy: () => false }]
    const [beside] = placeLabels([candidate({ positions: ['E', 'W'], offset: 12, marks })], BOUNDS)
    const [centred] = placeLabels([candidate({ positions: ['C', 'W'], marks })], BOUNDS)
    expect(beside.position).toBe('W')
    expect(centred.position).toBe('C')
  })

  it('links a label about as close to another mark as to its own, or leaves it out', () => {
    const { width } = labelSize('Alpha')
    const markAt = (x: number) => ({ x, y: 50, reach: 0, gapTo: (box: LabelBox) => pointToBox([x, 50], box), slideOff: () => 0, isCrossedBy: () => false })
    const own = markAt(100)
    const other = markAt(100 + 3 + width + 3.5)
    const between = candidate({ positions: ['E'], offset: 3, mark: own, marks: [own, other] })
    const [linked] = placeLabels([between], BOUNDS)
    expect(linked.callout).toBeDefined()
    expect(placeLabels([{ ...between, callout: false }], BOUNDS)).toEqual([])
  })

  it('never places a label outside the bounds', () => {
    const corners: [number, number][] = [[1, 1], [199, 1], [1, 99], [199, 99]]
    const centred = corners.map((anchor, index) => candidate({ id: String(index), anchor }))
    expect(placeLabels(centred, BOUNDS)).toEqual([])
    const [label] = placeLabels([candidate({ anchor: [198, 50], positions: ['E', 'W'] })], BOUNDS)
    expect(label.position).toBe('W')
    expect(label.x - measureTextWidth('Alpha', 11)).toBeGreaterThanOrEqual(0)
  })

  it('adds a callout when the label lands more than `offset` px from its anchor', () => {
    const near = candidate({ id: 'near', priority: 2, positions: ['E'], offset: 5 })
    const displaced = candidate({ id: 'displaced', anchor: [100, 58], positions: ['E'], offset: 5 })
    const [first, second] = placeLabels([displaced, near], BOUNDS)
    expect(first.id).toBe('near')
    expect(first.callout).toBeUndefined()
    expect(Math.hypot(second.x - 100, second.y - 58)).toBeGreaterThan(5)
    const [start, end] = second.callout!
    expect(start).toEqual([100, 58])
    expect(end[0]).toBeGreaterThan(105)
    expect(end[0]).toBeLessThan(second.x)
  })

  it('leaves out an optional label when its line has to run over another label', () => {
    const near = candidate({ id: 'near', priority: 2, positions: ['E'], offset: 5 })
    const displaced = candidate({ id: 'displaced', anchor: [100, 52], positions: ['E'], offset: 5 })
    const placed = placeLabels([displaced, near], BOUNDS)
    expect(placed.map(({ id }) => id)).toEqual(['near'])
  })

  it('drops the label rather than moving it away when callouts are off', () => {
    const near = candidate({ id: 'near', priority: 2, positions: ['E'] })
    const crowded = candidate({ id: 'crowded', positions: ['E'], callout: false })
    const placed = placeLabels([near, crowded], BOUNDS)
    expect(placed.map(label => label.id)).toEqual(['near'])
  })

  it('keeps a callout off the other boxes, except those around its anchor', () => {
    const crowded = candidate({ positions: ['N', 'E'] })
    const above = { x: 90, y: 40, width: 20, height: 5 }
    const around = { x: 90, y: 40, width: 20, height: 20 }
    const [turned] = placeLabels([crowded], BOUNDS, [above])
    const [straight] = placeLabels([crowded], BOUNDS, [around])
    expect(turned.position).toBe('E')
    expect(straight.position).toBe('N')
  })

  it('still places a label whose callout has to cross another box', () => {
    const above = { x: 90, y: 40, width: 20, height: 5 }
    const [label] = placeLabels([candidate({ positions: ['N'] })], BOUNDS, [above])
    expect(label.callout).toBeDefined()
  })

  describe('with a line that has to cross something', () => {
    const above = { x: 0, y: 37, width: 200, height: 8 }
    const markAt = (y: number): LabelledMark => ({ x: 100, y, reach: 0, gapTo: box => pointToBox([100, y], box), slideOff: () => 0, isCrossedBy: () => false })
    const own = markAt(50)
    const linked = candidate({ positions: ['N'], mark: own })

    it('leaves the line out when the label is nearest to its own mark', () => {
      const [label] = placeLabels([{ ...linked, marks: [own] }], BOUNDS, [above])
      expect(label.position).toBe('N')
      expect(label.callout).toBeUndefined()
    })

    it('keeps the line when another mark is nearer, or when it is always asked for', () => {
      const [astray] = placeLabels([{ ...linked, marks: [own, markAt(13)] }], BOUNDS, [above])
      const [asked] = placeLabels([{ ...linked, marks: [own], alwaysCallout: true }], BOUNDS, [above])
      expect(astray.callout).toBeDefined()
      expect(asked.callout).toBeDefined()
    })

    it('keeps the line when the label is far from its mark', () => {
      const thick = { ...above, y: 25, height: 20 }
      const [label] = placeLabels([{ ...linked, marks: [own] }], BOUNDS, [thick])
      expect(label.callout).toBeDefined()
    })

    it('goes to a side where the line crosses no other mark', () => {
      const other = { ...markAt(90), isCrossedBy: ([, [, y]]: Line) => y < 50 }
      const [label] = placeLabels([{ ...linked, positions: ['N', 'E'], marks: [own, other], alwaysCallout: true }], BOUNDS)
      expect(label.position).toBe('E')
    })
  })

  it('keeps off the marks around the farthest places too', () => {
    const walls = [
      { x: 40, y: 97, width: 360, height: 103 },
      { x: 0, y: 0, width: 103, height: 200 },
      { x: 135, y: 0, width: 265, height: 200 },
      { x: 0, y: 0, width: 400, height: 82 },
    ]
    const crowded = candidate({ anchor: [50, 150], positions: ['NE'], required: true })
    const inTheHole = boxMark({ x: 118, y: 88, width: 4, height: 4 })
    const [free] = placeLabels([crowded], { width: 400, height: 200 }, walls)
    const [taken] = placeLabels([{ ...crowded, marks: [inTheHole] }], { width: 400, height: 200 }, walls)
    expect(free.x).toBeCloseTo(103.7, 0)
    expect(taken.x).not.toBeCloseTo(free.x, 0)
  })

  it('comes a little nearer to its mark rather than let its callout cross a box', () => {
    const above = { x: 0, y: 30, width: 200, height: 3.5 }
    const [label] = placeLabels([candidate({ positions: ['N'] })], BOUNDS, [above])
    expect(label.callout).toBeUndefined()
    expect(label.y).toBeLessThan(50)
  })

  it('makes way for a callout, but one of a higher priority only as a last resort', () => {
    const inTheWay = candidate({ id: 'way', anchor: [88, 40], positions: ['C', 'W'] })
    const linked = candidate({ positions: ['N'] })
    const [equal] = placeLabels([inTheWay, linked], BOUNDS)
    const [higher] = placeLabels([{ ...inTheWay, priority: 2 }, { ...linked, positions: ['N', 'S'] }], BOUNDS)
    const [lastResort] = placeLabels([{ ...inTheWay, priority: 2 }, linked], BOUNDS)
    expect(equal.position).toBe('W')
    expect(higher.position).toBe('C')
    expect(lastResort.position).toBe('W')
  })

  it('keeps later labels off a callout, but not off the room beside a diagonal one', () => {
    const line = candidate({ id: 'line', priority: 2, positions: ['SE'], alwaysCallout: true })
    const [{ callout }] = placeLabels([line], BOUNDS)
    const [[x1, y1], [x2, y2]] = callout!
    const small = candidate({ text: '.', fontSize: 2, positions: ['C', 'E'] })
    const [, onLine] = placeLabels([line, { ...small, anchor: [(x1 + x2) / 2, (y1 + y2) / 2] }], BOUNDS)
    const [, besideLine] = placeLabels([line, { ...small, anchor: [x2, y1] }], BOUNDS)
    expect(onLine.position).toBe('E')
    expect(besideLine.position).toBe('C')
  })

  it('clears a mark taller than it is wide', () => {
    const tall = candidate({ offset: 3, extent: { top: 27, bottom: 17, halfWidth: 2 } })
    const [above] = placeLabels([{ ...tall, positions: ['N'] }], BOUNDS)
    const [below] = placeLabels([{ ...tall, positions: ['S'] }], BOUNDS)
    const [beside] = placeLabels([{ ...tall, positions: ['E'] }], BOUNDS)
    const [corner] = placeLabels([{ ...tall, positions: ['SW'] }], BOUNDS)
    expect(above.y).toBeLessThan(50 - 30)
    expect(below.y).toBeGreaterThan(50 + 20)
    expect(beside.x).toBe(105)
    expect(corner.x).toBe(95)
    expect(corner.y).toBeGreaterThan(50 + 20)
  })

  it('does not count a diagonal position as displaced', () => {
    const [label] = placeLabels([candidate({ positions: ['NE'], offset: 7 })], BOUNDS)
    expect(label.position).toBe('NE')
    expect(label.callout).toBeUndefined()
  })

  it('reserves room for every line of a stacked label', () => {
    const below = candidate({ id: 'below', anchor: [100, 60] })
    const single = candidate({ priority: 2, anchor: [100, 45] })
    const stacked = { ...single, text: 'Alpha\n10' }
    expect(placeLabels([single, below], BOUNDS)).toHaveLength(2)
    expect(placeLabels([stacked, below], BOUNDS)).toHaveLength(1)
  })

  describe('a required label', () => {
    const required = (props: Partial<LabelCandidate>) => candidate({ required: true, ...props })

    function expectInside({ text, x, y, textAnchor }: PlacedLabel): void {
      const { width, height } = labelSize(text)
      const left = x - { start: 0, middle: width / 2, end: width }[textAnchor]
      const top = y - height / 2
      expect(left).toBeGreaterThanOrEqual(0)
      expect(top).toBeGreaterThanOrEqual(0)
      expect(left + width).toBeLessThanOrEqual(BOUNDS.width)
      expect(top + height).toBeLessThanOrEqual(BOUNDS.height)
    }

    it('goes to the other side of its anchor when its position is out of bounds', () => {
      const mark = { x: 184, y: 44, width: 12, height: 12 }
      const [label] = placeLabels([required({ text: 'Gare du Nord', anchor: [190, 50], positions: ['E'], offset: 9 })], BOUNDS, [mark])
      expectInside(label)
      expect(label.text).toBe('Gare du Nord')
      expect(label.position).toBe('W')
    })

    it('slides along the edge to keep its position', () => {
      const [label] = placeLabels([required({ text: 'Gare du Nord', anchor: [190, 50], positions: ['N'] })], BOUNDS)
      expectInside(label)
      expect(label.position).toBe('N')
      expect(label.y).toBeLessThan(50)
    })

    it('is shortened when it is wider than the bounds', () => {
      const text = 'A label of about fifty characters, or a little more\nShort'
      const [label] = placeLabels([required({ text, anchor: [60, 50] })], BOUNDS)
      expectInside(label)
      expect(label.text).toMatch(/^A label.*…\nShort$/)
    })

    it('moves apart from another one pinned to the same side', () => {
      const [first, second] = placeLabels([
        required({ id: 'first', text: 'Pinned E', positions: ['E'] }),
        required({ id: 'second', text: 'Pinned E too', anchor: [102, 50], positions: ['E'] }),
      ], BOUNDS)
      expect(first.position).toBe('E')
      expect(second.position).toBe('W')
      expectInside(second)
    })

    it('leaves a gap beside another one', () => {
      const { width } = labelSize('anchor')
      const [first, second] = placeLabels([
        required({ id: 'first', text: 'anchor', anchor: [60, 50] }),
        required({ id: 'second', text: 'anchor', anchor: [60 + width + 1, 50] }),
      ], BOUNDS)
      expect(first.position).toBe('C')
      expect(second.position).not.toBe('C')
    })

    it('covers as little as it can when there is no room left', () => {
      const obstacles = [{ x: 0, y: 0, width: 200, height: 55 }, { x: 0, y: 64, width: 200, height: 36 }]
      const [label] = placeLabels([required({ positions: ['N'], callout: false })], BOUNDS, obstacles)
      expect(label.y).toBeGreaterThan(50)
    })
  })
})

describe('drawLabels', () => {
  it('draws the text and its callout, and keeps later layers off earlier ones', () => {
    const ctx = mapContext()
    drawLabels(ctx, 'test-first', [candidate({ color: '#123456' })])
    const placed = drawLabels(ctx, 'test-second', [candidate({ id: 'b', positions: ['C', 'E'] })])
    const texts = [...ctx.overlay.querySelectorAll('text.bc-map__label')]
    expect(texts.map(text => text.getAttribute('data-label-id'))).toEqual(['a', 'b'])
    expect(texts[0].getAttribute('fill')).toBe('#123456')
    expect(texts[0].closest('[pointer-events="none"]')).not.toBeNull()
    expect(placed[0].callout).toBeDefined()
    expect(ctx.overlay.querySelectorAll('.test-second line.bc-map__callout')).toHaveLength(1)
    expect(ctx.overlay.querySelectorAll('.test-first line')).toHaveLength(0)
  })
})
