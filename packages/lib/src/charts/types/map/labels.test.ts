import { describe, expect, it } from 'vitest'
import { measureTextWidth } from '../../text-measure'
import type { MapContext } from './context'
import { drawLabels, placeLabels, type LabelBox, type LabelCandidate } from './labels'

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

  it('keeps a label off the other marks, unless it is in the center', () => {
    const gapTo = ({ x, width }: LabelBox) => Math.max(110 - x - width, 0)
    const marks = [{ x: 110, y: 50, reach: 0, gapTo, slideOff: () => 0 }]
    const [beside] = placeLabels([candidate({ positions: ['E', 'W'], offset: 12, marks })], BOUNDS)
    const [centred] = placeLabels([candidate({ positions: ['C', 'W'], marks })], BOUNDS)
    expect(beside.position).toBe('W')
    expect(centred.position).toBe('C')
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
    const displaced = candidate({ id: 'displaced', anchor: [100, 52], positions: ['E'], offset: 5 })
    const [first, second] = placeLabels([displaced, near], BOUNDS)
    expect(first.id).toBe('near')
    expect(first.callout).toBeUndefined()
    expect(Math.hypot(second.x - 100, second.y - 52)).toBeGreaterThan(5)
    const [start, end] = second.callout!
    expect(start).toEqual([100, 52])
    expect(end[0]).toBeGreaterThan(105)
    expect(end[0]).toBeLessThan(second.x)
  })

  it('drops the label rather than moving it away when callouts are off', () => {
    const near = candidate({ id: 'near', priority: 2, positions: ['E'] })
    const crowded = candidate({ id: 'crowded', positions: ['E'], callout: false })
    const placed = placeLabels([near, crowded], BOUNDS)
    expect(placed.map(label => label.id)).toEqual(['near'])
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
