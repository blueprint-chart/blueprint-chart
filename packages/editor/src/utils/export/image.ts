import { buildFrameSvg, inlineThemeColors, removeForbiddenCharacters } from '@blueprint-chart/lib'
import type { ChartAccessibility, FrameSvgLayout, FrameSvgTextBlock } from '@blueprint-chart/lib'

export function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function createSvgBlob(svgString: string): Blob {
  const valid = removeForbiddenCharacters(svgString)
  return new Blob([valid], { type: 'image/svg+xml;charset=utf-8' })
}

export function exportSvg(svgElement: SVGElement, filename = 'chart.svg') {
  const serializer = new XMLSerializer()
  const svgString = serializer.serializeToString(svgElement)
  const blob = createSvgBlob(svgString)
  triggerDownload(blob, filename)
}

function rasterize(svgString: string, width: number, height: number, filename: string): Promise<void> {
  const svgBlob = createSvgBlob(svgString)
  const url = URL.createObjectURL(svgBlob)

  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        URL.revokeObjectURL(url)
        reject(new Error('Could not get canvas context'))
        return
      }
      ctx.drawImage(img, 0, 0, width, height)
      canvas.toBlob((blob) => {
        URL.revokeObjectURL(url)
        if (!blob) {
          reject(new Error('Could not create PNG blob'))
          return
        }
        triggerDownload(blob, filename)
        resolve()
      }, 'image/png')
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Failed to load SVG image'))
    }
    img.src = url
  })
}

export function exportPng(svgElement: SVGElement, width: number, height: number, filename = 'chart.png'): Promise<void> {
  const serializer = new XMLSerializer()
  return rasterize(serializer.serializeToString(svgElement), width, height, filename)
}

function getTextStyle(el: Element) {
  const cs = globalThis.getComputedStyle(el)
  return {
    fontSize: parseFloat(cs.fontSize),
    fontWeight: cs.fontWeight,
    fontFamily: cs.fontFamily,
    fill: cs.color,
    fontStyle: cs.fontStyle !== 'normal' ? cs.fontStyle : undefined,
  }
}

function resolveBackground(el: HTMLElement): string {
  let current: HTMLElement | null = el
  while (current) {
    const bg = globalThis.getComputedStyle(current).backgroundColor
    // Skip transparent / rgba(..., 0) backgrounds
    if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') {
      return bg
    }
    current = current.parentElement
  }
  return '#ffffff'
}

const FRAME_TEXT_SELECTORS = '.bc-frame-title, .bc-frame-description, .bc-frame-note:not(ol), .bc-map__annotation-list > li, .bc-frame-byline, .bc-frame-source, .bc-frame-credit'

interface TextLine {
  text: string
  left: number
  top: number
  bottom: number
}

function addCharacter(lines: TextLine[], character: string, rect: DOMRect | undefined) {
  const line = lines.at(-1)
  if (/\s/.test(character)) {
    if (line && !line.text.endsWith(' ')) {
      line.text += ' '
    }
    return
  }
  if (!rect) {
    return
  }
  const middle = (rect.top + rect.bottom) / 2
  if (!line || middle > line.bottom) {
    lines.push({ text: character, left: rect.left, top: rect.top, bottom: rect.bottom })
    return
  }
  line.text += character
  line.left = Math.min(line.left, rect.left)
}

/** SVG text does not wrap, so each line is read where the browser broke it. */
function readLines(el: Element): TextLine[] {
  const lines: TextLine[] = []
  const range = document.createRange()
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode
    let offset = 0
    for (const character of node.textContent ?? '') {
      range.setStart(node, offset)
      offset += character.length
      range.setEnd(node, offset)
      const [rect] = range.getClientRects()
      addCharacter(lines, character, rect)
    }
  }
  return lines.map(line => ({ ...line, text: line.text.trimEnd() }))
}

/** A clamped title still lays out the lines it hides. */
function dropHiddenLines(lines: TextLine[], bottom: number): TextLine[] {
  const visible = lines.filter(line => (line.top + line.bottom) / 2 < bottom)
  const last = visible.at(-1)
  if (last && visible.length < lines.length) {
    last.text += '…'
  }
  return visible
}

/** The number of a list item is a marker, which is not part of its text. */
function listNumber(el: Element): string {
  if (!el.matches('ol > li')) {
    return ''
  }
  const siblings = [...el.parentElement!.children]
  const position = siblings.indexOf(el) + 1
  return `${position}. `
}

function frameLines(el: Element): TextLine[] {
  const { left, bottom } = el.getBoundingClientRect()
  const lines = dropHiddenLines(readLines(el), bottom)
  const [first] = lines
  // On the page, a list number or the credit logo stands before the text.
  if (first && el.matches('ol > li, .bc-frame-credit')) {
    first.text = listNumber(el) + first.text
    first.left = left
  }
  return lines
}

function readAccessibility(svgEl: SVGElement): ChartAccessibility {
  return {
    label: svgEl.getAttribute('aria-label') ?? '',
    description: svgEl.querySelector('desc')?.textContent ?? '',
  }
}

/** Nothing can be reached in a picture: the plot is a single image, as in a headless export. */
function flattenAccessibility(plot: SVGElement) {
  const interactive = plot.querySelectorAll('[tabindex], [role], [aria-label]')
  interactive.forEach((el) => {
    el.removeAttribute('tabindex')
    el.removeAttribute('role')
    el.removeAttribute('aria-label')
  })
  plot.removeAttribute('tabindex')
  plot.removeAttribute('aria-describedby')
  plot.setAttribute('role', 'img')
}

/**
 * Measure the live frame and describe it as an SVG layout. The browser owns the
 * real text metrics here, so lines and positions are read from the page rather
 * than from the headless estimator, but both feed the same emitter.
 */
function measureFrameLayout(rootElement: HTMLElement, svgEl: SVGElement): { layout: FrameSvgLayout, plot: string } {
  const rootRect = rootElement.getBoundingClientRect()
  const blocks: FrameSvgTextBlock[] = []
  for (const el of rootElement.querySelectorAll(FRAME_TEXT_SELECTORS)) {
    const rect = el.getBoundingClientRect()
    if (rect.width === 0) {
      continue
    }
    const style = getTextStyle(el)
    for (const line of frameLines(el)) {
      blocks.push({
        text: line.text,
        x: line.left - rootRect.left,
        y: line.top - rootRect.top + style.fontSize,
        ...style,
      })
    }
  }

  const svgRect = svgEl.getBoundingClientRect()
  const svgClone = svgEl.cloneNode(true) as SVGElement
  flattenAccessibility(svgClone)
  svgClone.querySelectorAll('.bc-map__controls, .bc-map__hint').forEach(el => el.remove())
  svgClone.setAttribute('width', String(svgRect.width))
  svgClone.setAttribute('height', String(svgRect.height))
  svgClone.style.removeProperty('width')
  svgClone.style.removeProperty('height')
  const serializer = new XMLSerializer()
  const svgStyle = globalThis.getComputedStyle(svgEl)
  const colorOf = (variable: string) => svgStyle.getPropertyValue(variable).trim()

  return {
    layout: {
      width: Math.ceil(rootRect.width),
      height: Math.ceil(rootRect.height),
      plot: {
        x: svgRect.left - rootRect.left,
        y: svgRect.top - rootRect.top,
        width: svgRect.width,
        height: svgRect.height,
      },
      blocks,
      background: resolveBackground(rootElement),
      color: globalThis.getComputedStyle(rootElement).color || '#333333',
      fontFamily: globalThis.getComputedStyle(rootElement).fontFamily || 'sans-serif',
    },
    plot: inlineThemeColors(serializer.serializeToString(svgClone), colorOf),
  }
}

/**
 * Build a standalone SVG of the whole frame: chrome as native `<text>`, chart
 * nested as SVG. No `foreignObject`, so the result rasterises without tainting
 * a canvas.
 */
export function buildFrameSvgFromDom(rootElement: HTMLElement): { markup: string, width: number, height: number } | null {
  const svgEl = rootElement.querySelector('svg')
  if (!svgEl) {
    return null
  }
  const { layout, plot } = measureFrameLayout(rootElement, svgEl)
  return {
    markup: buildFrameSvg(layout, plot, readAccessibility(svgEl)),
    width: layout.width,
    height: layout.height,
  }
}

export function exportFrameSvg(rootElement: HTMLElement, filename = 'chart.svg') {
  const built = buildFrameSvgFromDom(rootElement)
  if (!built) {
    return
  }
  const blob = createSvgBlob(built.markup)
  triggerDownload(blob, filename)
}

export function exportFramePng(
  rootElement: HTMLElement,
  scale = 2,
  filename = 'chart.png',
): Promise<void> {
  const built = buildFrameSvgFromDom(rootElement)
  if (!built) {
    return Promise.reject(new Error('No chart to export'))
  }
  return rasterize(
    built.markup,
    Math.ceil(built.width * scale),
    Math.ceil(built.height * scale),
    filename,
  )
}
