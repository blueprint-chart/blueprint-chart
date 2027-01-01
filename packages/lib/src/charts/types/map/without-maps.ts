/** Stands in for the map code in `lib.iife.js`. See `vite.lib.config.ts`. */
export function render(): void {
  throw new Error('Maps need the file lib.maps.iife.js next to lib.iife.js.')
}

export function keepMapFocus(_container: HTMLElement, redraw: () => void): void {
  redraw()
}

export function describeMap(): string {
  return ''
}
