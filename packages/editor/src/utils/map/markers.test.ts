import { mapLonLatAt } from '@blueprint-chart/lib'
import { formatLonLat, locate, swapCoordinates } from './markers'

vi.mock('@blueprint-chart/lib', async (importOriginal) => {
  const lib = await importOriginal<typeof import('@blueprint-chart/lib')>()
  return { ...lib, mapLonLatAt: vi.fn() }
})

describe('markers', () => {
  it('writes a longitude and a latitude with 5 decimals at most', () => {
    expect(formatLonLat([2.3514992, 48.8566101])).toBe('2.3515,48.85661')
    expect(formatLonLat([-0.0000001, 10])).toBe('0,10')
  })

  it('swaps the order of coordinates and keeps their digits', () => {
    expect(swapCoordinates('2.3514992,48.850')).toBe('48.850, 2.3514992')
    expect(swapCoordinates('48.85, 2.35')).toBe('2.35, 48.85')
    expect(swapCoordinates('Paris')).toBe('Paris')
    expect(swapCoordinates('')).toBe('')
  })

  it('keeps enough decimals for a pixel to count on a close view', () => {
    const container = document.createElement('div')
    const zoomTo = (degreesPerPixel: number) => {
      vi.mocked(mapLonLatAt).mockImplementation((_, x, y) => [2 + x * degreesPerPixel, 48 + y * degreesPerPixel])
    }
    zoomTo(0.01234567)
    expect(locate(container, 1, 0)).toBe('2.01235,48')
    zoomTo(0.0000012)
    expect(locate(container, 1, 0)).toBe('2.0000012,48')
    vi.mocked(mapLonLatAt).mockReturnValue(undefined)
    expect(locate(container, 1, 0)).toBeUndefined()
  })
})
