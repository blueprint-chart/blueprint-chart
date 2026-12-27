import { describe, expect, it } from 'vitest'
import { nearest } from './suggest'

describe('nearest', () => {
  it.each([
    ['prefers a name that completes the typed one on equal distances', ['tilt', 'tiles'], 'tiles'],
    ['keeps a completing name listed first', ['tiles', 'tilt'], 'tiles'],
    ['prefers a closer name over a completing one', ['tilexy', 'tilt'], 'tilt'],
  ])('%s', (_, candidates, expected) => {
    expect(nearest('tile', candidates)).toBe(expected)
  })
})
