import { describe, expect, it } from 'vitest'
import { listMarkerIcons, MARKER_ICONS } from './marker-icons'

describe('marker icons', () => {
  it('lists the icons, drawn in a 24 by 24 box', () => {
    const names = listMarkerIcons()
    expect(names).toHaveLength(24)
    expect(names).toEqual(expect.arrayContaining(['map-pin', 'train', 'graduation-cap', 'check']))
    for (const name of names) {
      const [, x, y] = MARKER_ICONS[name].match(/^M([\d.]+) ([\d.]+)/i)!
      expect(Number(x), name).toBeLessThanOrEqual(24)
      expect(Number(y), name).toBeLessThanOrEqual(24)
    }
  })
})
