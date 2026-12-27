/**
 * Shared text measurement for the layout estimators: axis tick density, legend
 * item advance, arc label margins and annotation wrapping all need to know how
 * wide a string will actually render.
 *
 * Three sources, first available wins:
 * 1. an offscreen 2D canvas — the browser and the editor;
 * 2. a detached SVG `<text>` and `getComputedTextLength()` — what the Node
 *    backend has, through the jsdom shim in `render/backends/text-shim.ts`;
 * 3. the per-glyph estimate below, when a render environment offers neither.
 *
 * The result is never below the estimate. The font the Node backend bundles
 * (DejaVu Sans) has no CJK glyphs, so measuring Japanese text there returns the
 * width of the notdef box (~0.6em) rather than the ~1em a CJK face advances;
 * without the floor, wide scripts would be under-reserved headlessly.
 */

const SVG_NS = 'http://www.w3.org/2000/svg'

// Same stack as --bc-frame-font-family (chart.scss), which every chart text
// inherits. Measuring the generic `sans-serif` instead understates the width by
// a few percent, which is enough to overflow an explicit maxWidth.
const FONT_FAMILY = 'system-ui, -apple-system, sans-serif'

// East Asian Wide and Fullwidth ranges: one glyph advances a full em.
const WIDE_GLYPH = /[\u1100-\u115f\u2e80-\ua4cf\ua960-\ua97f\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe19\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/
const WIDE_EM = 1
// Lower bound for a Latin/Cyrillic glyph; the real average is nearer 0.55em.
const NARROW_EM = 0.5

let cachedContext: CanvasRenderingContext2D | null = null
// The Node backend swaps `document` per render, so the cached context has to be
// invalidated when the document it came from is gone.
let cachedContextDocument: Document | null = null

function estimateWidth(text: string, fontSizePx: number): number {
  let em = 0
  for (const char of text) {
    em += WIDE_GLYPH.test(char) ? WIDE_EM : NARROW_EM
  }
  return em * fontSizePx
}

function canvasContext(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') {
    return null
  }
  if (cachedContextDocument !== document) {
    cachedContextDocument = document
    try {
      cachedContext = document.createElement('canvas').getContext('2d')
    }
    catch {
      cachedContext = null
    }
  }
  return cachedContext
}

function canvasWidth(text: string, fontSizePx: number, fontWeight: number | string): number | null {
  const ctx = canvasContext()
  if (!ctx) {
    return null
  }
  ctx.font = `${fontWeight} ${fontSizePx}px ${FONT_FAMILY}`
  const width = ctx.measureText(text).width
  return width > 0 ? width : null
}

function svgTextWidth(text: string, fontSizePx: number, fontWeight: number | string): number | null {
  if (typeof document === 'undefined' || typeof document.createElementNS !== 'function') {
    return null
  }
  const svg = document.createElementNS(SVG_NS, 'svg')
  const node = document.createElementNS(SVG_NS, 'text') as SVGTextContentElement
  node.setAttribute('font-size', String(fontSizePx))
  node.setAttribute('font-weight', String(fontWeight))
  node.textContent = text
  svg.appendChild(node)
  if (typeof node.getComputedTextLength !== 'function') {
    return null
  }
  // A detached node has no layout in a real browser, which reports 0.
  const width = node.getComputedTextLength()
  return width > 0 ? width : null
}

/** Rendered width of `text` in px at `fontSizePx` and `fontWeight`, in the chart font. */
export function measureTextWidth(text: string, fontSizePx: number, fontWeight: number | string = 'normal'): number {
  if (text === '') {
    return 0
  }
  const measured = canvasWidth(text, fontSizePx, fontWeight) ?? svgTextWidth(text, fontSizePx, fontWeight) ?? 0
  return Math.max(measured, estimateWidth(text, fontSizePx))
}

/** Rendered width of the widest of `texts`, or 0 when there are none. */
export function measureMaxTextWidth(texts: string[], fontSizePx: number, fontWeight: number | string = 'normal'): number {
  let max = 0
  for (const text of texts) {
    const width = measureTextWidth(text, fontSizePx, fontWeight)
    if (width > max) {
      max = width
    }
  }
  return max
}

/**
 * Longest prefix of `text` that fits in `maxWidth`, with `suffix` appended when
 * anything had to be dropped. Returns `text` unchanged when it already fits.
 */
export function truncateToWidth(text: string, maxWidth: number, fontSizePx: number, suffix = '…', fontWeight: number | string = 'normal'): string {
  if (measureTextWidth(text, fontSizePx, fontWeight) <= maxWidth) {
    return text
  }
  const chars = [...text]
  const suffixWidth = measureTextWidth(suffix, fontSizePx, fontWeight)
  let kept = chars.length
  while (kept > 1 && measureTextWidth(chars.slice(0, kept).join(''), fontSizePx, fontWeight) + suffixWidth > maxWidth) {
    kept--
  }
  return chars.slice(0, kept).join('') + suffix
}

/** Lines of `text` that each fit in `maxWidth`. */
export function wrapToWidth(text: string, maxWidth: number, fontSizePx: number): string[] {
  const lines: string[] = []
  // Explicit newlines are hard breaks. Wrap each one to maxWidth on its own so
  // a `\n` in the BPC survives wrapping instead of collapsing into whitespace.
  for (const paragraph of text.split('\n')) {
    let line = ''
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word
      if (line && measureTextWidth(candidate, fontSizePx) > maxWidth) {
        lines.push(line)
        line = word
      }
      else {
        line = candidate
      }
      // A URL or a CJK sentence offers no whitespace to break on, so a single
      // token wider than the box is broken mid-string instead of ignoring
      // maxWidth altogether.
      let head = truncateToWidth(line, maxWidth, fontSizePx, '')
      while (head !== line) {
        lines.push(head)
        line = line.slice(head.length)
        head = truncateToWidth(line, maxWidth, fontSizePx, '')
      }
    }
    lines.push(line)
  }
  return lines
}
