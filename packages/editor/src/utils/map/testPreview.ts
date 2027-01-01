/** A drawn map for tests, after its layer of regions: each marker with its label, 100 px apart. The map moves by one degree every 10 px. */
export function drawMarkers(ids: string[]): HTMLElement {
  const container = document.createElement('div')
  container.tabIndex = -1
  const markers = ids.map((id, index) => `<g class="bc-map__marker" data-marker-id="${id}" data-layer-index="${index + 1}"><rect class="bc-map__touch-area" /><circle r="6" /></g>`)
  const labels = ids.map((id, index) => `<g class="bc-map__marker-label" data-layer-index="${index + 1}"><text data-label-id="${id}">${id}</text></g>`)
  container.innerHTML = `<svg class="bc-map"><g class="overlay">${markers.join('')}${labels.join('')}</g><g class="bc-map__controls"><g role="button"></g></g></svg>`
  document.body.replaceChildren(container)
  stubMatrix(container.querySelector('.overlay')!, 0)
  container.querySelectorAll('.bc-map__marker').forEach((marker, index) => stubMatrix(marker, (index + 1) * 100))
  return container
}

function stubMatrix(element: Element, position: number) {
  Object.assign(element, { getScreenCTM: () => ({ a: 1, d: 1, e: position, f: position }) })
}

export function lonLatOfPixel(_container: HTMLElement, x: number, y: number): [number, number] | undefined {
  return x < 0 ? undefined : [x / 10, y / 10]
}

export function point(target: Element, type: string, clientX: number, clientY: number): Event {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY })
  Object.assign(event, { pointerId: 1 })
  target.dispatchEvent(event)
  return event
}
