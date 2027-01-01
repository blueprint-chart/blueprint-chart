import * as d3 from 'd3'
import { computePosition, flip, offset, shift, type ReferenceElement } from '@floating-ui/dom'
import type { D3Blueprint, Plugin } from 'd3-blueprint'
import { buildNumberFormatter } from '../format-helpers'

const TOOLTIP_CLASS = 'bc-tooltip'

function ensureStyles(): void {
  if (document.getElementById('bc-tooltip-styles')) {
    return
  }
  const style = document.createElement('style')
  style.id = 'bc-tooltip-styles'
  style.textContent = `
    .${TOOLTIP_CLASS} {
      position: absolute;
      pointer-events: none;
      background: var(--bs-body-bg, #fff);
      color: var(--bs-body-color, #212529);
      border: 1px solid var(--bs-border-color, #dee2e6);
      border-radius: 4px;
      padding: 6px 10px;
      font-size: 13px;
      box-shadow: 0 2px 8px rgba(0,0,0,0.12);
      max-width: 240px;
      overflow-wrap: break-word;
      white-space: pre-line;
      z-index: 9999;
      display: none;
    }
  `
  document.head.appendChild(style)
}

export function makeDefaultFormat(numberFormat?: string): (d: unknown) => string {
  const fmtFn = numberFormat ? buildNumberFormatter(numberFormat) : null
  const fmtValue = (v: unknown) => typeof v === 'number' && fmtFn ? fmtFn(v) : String(v)

  return (d: unknown): string => {
    if (d && typeof d === 'object') {
      // d3.PieArcDatum
      if ('data' in d && typeof (d as { data: unknown }).data === 'number') {
        return fmtValue((d as { data: number }).data)
      }
      // Multi-series datum: named before the label-only form below, which
      // would otherwise always win and reduce every bar in a group to the
      // same label. Same shape as the proximity tooltip (proximity.ts:82).
      // Only bar-multi carries `series`; the other four stacked and grouped
      // families name it `seriesName`.
      const obj = d as Record<string, unknown>
      const series = typeof obj.series === 'string'
        ? obj.series
        : typeof obj.seriesName === 'string' ? obj.seriesName : null
      if (series !== null && 'label' in obj && 'value' in obj) {
        return `${series} – ${obj.label}: ${fmtValue(obj.value)}`
      }
      // Bar/line datum with label + value
      if ('label' in obj && 'value' in obj) {
        return `${obj.label}: ${fmtValue(obj.value)}`
      }
      // Multi-bar datum
      if ('series' in obj && 'value' in obj) {
        return `${obj.series}: ${fmtValue(obj.value)}`
      }
      if ('value' in obj) {
        return fmtValue(obj.value)
      }
    }
    return String(d)
  }
}

/** A mark cut by the edge of the chart, such as a region of a zoomed map, is pointed at in the middle of what is left in view. */
function anchorOf(mark: SVGElement): ReferenceElement {
  const view = mark.ownerSVGElement!.getBoundingClientRect()
  const box = mark.getBoundingClientRect()
  const left = Math.max(box.left, view.left)
  const right = Math.min(box.right, view.right)
  const top = Math.max(box.top, view.top)
  const bottom = Math.min(box.bottom, view.bottom)
  const isWhole = left === box.left && right === box.right && top === box.top && bottom === box.bottom
  if (isWhole) {
    return mark
  }
  const middle = new DOMRect((left + right) / 2, (top + bottom) / 2)
  return { getBoundingClientRect: () => middle, contextElement: mark }
}

export function createTooltipPlugin<TData = unknown>(options?: {
  format?: (datum: unknown) => string
  numberFormat?: string
  /** Part of a mark to point at, instead of the whole. */
  anchorSelector?: string
}): Plugin<TData> {
  const fmt = options?.format ?? makeDefaultFormat(options?.numberFormat)
  const anchorSelector = options?.anchorSelector
  let tooltipEl: HTMLDivElement | null = null
  let removalObserver: MutationObserver | null = null
  const cleanups: (() => void)[] = []

  function hide(): void {
    removalObserver?.disconnect()
    tooltipEl?.remove()
  }

  /** A mark taken off the page never gets a mouseleave. */
  function hideWithMark(mark: SVGElement): void {
    removalObserver?.disconnect()
    removalObserver = new MutationObserver(() => {
      if (!mark.isConnected) {
        hide()
      }
    })
    removalObserver.observe(document, { childList: true, subtree: true })
  }

  return {
    name: 'tooltip',

    install() {
      ensureStyles()
      tooltipEl = document.createElement('div')
      tooltipEl.className = TOOLTIP_CLASS
      document.body.appendChild(tooltipEl)
    },

    postDraw(chart: D3Blueprint<TData>) {
      const base = (chart as unknown as { base: d3.Selection<SVGElement, unknown, null, undefined> }).base

      const targets = base.selectAll<SVGElement, unknown>('.bc-bar, .bc-dot, .bc-arc, .bc-map__region, .bc-map__symbol, .bc-map__marker')

      targets.each(function () {
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        const el = this

        const onEnter = () => {
          if (!tooltipEl) {
            return
          }
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const datum = d3.select(el).datum() as any
          tooltipEl.textContent = fmt(datum)
          tooltipEl.style.display = 'block'
          document.body.appendChild(tooltipEl)
          hideWithMark(el)

          const part = anchorSelector ? el.querySelector<SVGElement>(anchorSelector) : null
          const anchor = anchorOf(part ?? el)
          computePosition(anchor, tooltipEl, {
            placement: 'top',
            middleware: [offset(8), flip(), shift()],
          }).then(({ x, y }) => {
            if (!tooltipEl) {
              return
            }
            tooltipEl.style.left = `${x}px`
            tooltipEl.style.top = `${y}px`
          })
        }

        el.addEventListener('mouseenter', onEnter)
        el.addEventListener('mouseleave', hide)
        cleanups.push(() => {
          el.removeEventListener('mouseenter', onEnter)
          el.removeEventListener('mouseleave', hide)
        })
      })
    },

    destroy() {
      for (const cleanup of cleanups) {
        cleanup()
      }
      cleanups.length = 0
      hide()
      tooltipEl = null
    },
  }
}
