import { mapLonLatAt } from '@blueprint-chart/lib'

type LonLat = [number, number]

/** About a metre. */
const MIN_DIGITS = 5
const MAX_DIGITS = 8

export function formatLonLat(lonLat: LonLat, digits = MIN_DIGITS): string {
  const rounded = lonLat.map((degrees) => {
    const text = degrees.toFixed(digits)
    return Number(text)
  })
  return rounded.join(',')
}

/** Turns "longitude,latitude", the order of the BPC, into "latitude, longitude", the order web maps copy, and back. */
export function swapCoordinates(text: string): string {
  const parts = text.split(',').map(part => part.trim())
  return parts.reverse().join(', ')
}

/** Decimals that tell two neighbouring pixels apart, however close the view. */
function digitsBetween([lon, lat]: LonLat, [nextLon, nextLat]: LonLat): number {
  const step = Math.min(Math.abs(nextLon - lon), Math.abs(nextLat - lat))
  const digits = Math.ceil(-Math.log10(step)) + 1
  return Math.min(Math.max(digits, MIN_DIGITS), MAX_DIGITS)
}

/** The `at` of a marker under a client pixel, or undefined outside the map. */
export function locate(container: HTMLElement, clientX: number, clientY: number): string | undefined {
  const lonLat = mapLonLatAt(container, clientX, clientY)
  if (!lonLat) {
    return undefined
  }
  const neighbour = mapLonLatAt(container, clientX + 1, clientY + 1)
  const digits = neighbour && digitsBetween(lonLat, neighbour)
  return formatLonLat(lonLat, digits)
}
