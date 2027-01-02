import { describe, expect, it } from 'vitest'
import type { MapContext } from './context'
import { drawLabels } from './label-drawing'
import type { LabelCandidate } from './label-types'

const SVG_NS = 'http://www.w3.org/2000/svg'

function candidate(props: Partial<LabelCandidate> = {}): LabelCandidate {
  return { id: 'a', text: 'Alpha', anchor: [100, 50], priority: 1, ...props }
}

function mapContext(): MapContext {
  const overlay = document.createElementNS(SVG_NS, 'g')
  return { overlay, width: 200, height: 100 } as unknown as MapContext
}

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
