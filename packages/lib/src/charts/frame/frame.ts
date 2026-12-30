import * as d3 from 'd3'
import 'd3-transition'
import { D3Blueprint } from 'd3-blueprint'
import type { ChartData, FrameOptions } from '../types'

const SOURCE_CLASS = 'bc-frame-source'

/** What a container keeps from one render of its frame to the next. */
type FrameHost = HTMLElement & {
  /** What the footer gains once painted: scene buttons and the styles of the theme. */
  bcFooterGrowth?: number
  /** What the header gains from the styles of the theme, set after the render. */
  bcHeaderGrowth?: number
  bcCheckFooter?: () => void
  bcRedraw?: () => void
}

export interface FrameElements {
  wrapper: HTMLElement
  header: HTMLElement
  body: HTMLElement
  footer: HTMLElement
}

interface HeaderItem {
  tag: string
  className: string
  text: string
}

interface FooterItem {
  tag: string
  className: string
  text: string
  href?: string
  prefix?: string
  suffix?: string
  html?: string
  target?: string
  rel?: string
  download?: string
}

interface FrameData {
  headerItems: HeaderItem[]
  footerLeftItems: FooterItem[]
  footerRightItems: FooterItem[]
}

function fillFooterLeftItem(this: HTMLElement, d: FooterItem): void {
  this.textContent = ''
  if (d.prefix) {
    const prefixEl = document.createElement('span')
    prefixEl.className = 'bc-frame-source-prefix'
    prefixEl.textContent = d.prefix
    this.appendChild(prefixEl)
  }
  if (d.href) {
    const link = document.createElement('a')
    link.className = 'bc-frame-source-link'
    link.href = d.href
    link.textContent = d.text
    if (d.download) {
      link.download = d.download
    }
    this.appendChild(link)
  }
  else {
    this.appendChild(document.createTextNode(d.text))
  }
  if (d.suffix) {
    this.append(d.suffix)
  }
}

class FrameChart extends D3Blueprint<FrameData> {
  initialize() {
    const wrapper = this.base.append('div').attr('class', 'bc-frame')
    const header = wrapper.append('div').attr('class', 'bc-frame-header')
    wrapper.append('div').attr('class', 'bc-frame-body')
    wrapper.append('p').attr('class', 'bc-frame-note')
    const footer = wrapper.append('div').attr('class', 'bc-frame-footer')
      .style('display', 'flex')
      .style('justify-content', 'space-between')
      .style('align-items', 'center')
      .style('flex-wrap', 'wrap')
      .style('gap', '0.25rem 1rem')
    const footerLeft = footer.append('div').attr('class', 'bc-frame-footer-left')
      .style('display', 'flex')
      .style('flex-wrap', 'wrap')
      .style('gap', '0.25rem 0.75rem')
    const footerRight = footer.append('div').attr('class', 'bc-frame-footer-right')
      .style('display', 'flex')
      .style('align-items', 'center')

    this.layer('headerItems', header, {
      dataBind: (sel, data) => sel.selectAll<HTMLElement, HeaderItem>('.bc-frame-header-item').data(data.headerItems, d => d.className),
      insert: (sel) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return sel.append((d: any) => document.createElement(d.tag))
      },
      events: {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        enter: (sel: any) => {
          sel
            .attr('class', (d: HeaderItem) => d.className)
            .text((d: HeaderItem) => d.text)
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        merge: (sel: any) => {
          sel
            .attr('class', (d: HeaderItem) => d.className)
            .text((d: HeaderItem) => d.text)
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        exit: (sel: any) => {
          sel.remove()
        },
      },
    })

    this.layer('footerLeftItems', footerLeft, {
      dataBind: (sel, data) => sel.selectAll<Element, FooterItem>('.bc-frame-footer-item').data(data.footerLeftItems, d => d.className),
      insert: (sel) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return sel.append((d: any) => document.createElement(d.tag))
      },
      events: {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        enter: (sel: any) => {
          sel
            .attr('class', (d: FooterItem) => d.className)
            .each(fillFooterLeftItem)
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        merge: (sel: any) => {
          sel
            .attr('class', (d: FooterItem) => d.className)
            .each(fillFooterLeftItem)
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        exit: (sel: any) => {
          sel.remove()
        },
      },
    })

    this.layer('footerRightItems', footerRight, {
      dataBind: (sel, data) => sel.selectAll<Element, FooterItem>('.bc-frame-footer-item').data(data.footerRightItems, d => d.className),
      insert: (sel) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return sel.append((d: any) => document.createElement(d.tag))
      },
      events: {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        enter: (sel: any) => {
          sel
            .attr('class', (d: FooterItem) => d.className)
            .each(function (this: HTMLElement, d: FooterItem) {
              if (d.html) {
                const range = document.createRange()
                const fragment = range.createContextualFragment(d.html)
                this.appendChild(fragment)
              }
              else {
                this.textContent = d.text
              }
            })
          sel.filter((d: FooterItem) => !!d.href)
            .attr('href', (d: FooterItem) => d.href!)
          sel.filter((d: FooterItem) => !!d.target)
            .attr('target', (d: FooterItem) => d.target!)
          sel.filter((d: FooterItem) => !!d.rel)
            .attr('rel', (d: FooterItem) => d.rel!)
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        merge: (sel: any) => {
          sel
            .attr('class', (d: FooterItem) => d.className)
            .each(function (this: HTMLElement, d: FooterItem) {
              this.textContent = ''
              if (d.html) {
                const range = document.createRange()
                const fragment = range.createContextualFragment(d.html)
                this.appendChild(fragment)
              }
              else {
                this.textContent = d.text
              }
            })
          sel.filter((d: FooterItem) => !!d.href)
            .attr('href', (d: FooterItem) => d.href!)
          sel.filter((d: FooterItem) => !!d.target)
            .attr('target', (d: FooterItem) => d.target!)
          sel.filter((d: FooterItem) => !!d.rel)
            .attr('rel', (d: FooterItem) => d.rel!)
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        exit: (sel: any) => {
          sel.remove()
        },
      },
    })
  }
}

function buildHeaderItems(options: FrameOptions): HeaderItem[] {
  const items: HeaderItem[] = []
  if (options.title) {
    items.push({ tag: 'h3', className: 'bc-frame-title', text: options.title })
  }
  if (options.description) {
    items.push({ tag: 'p', className: 'bc-frame-description', text: options.description })
  }
  return items
}

function buildFooterLeftItems(options: FrameOptions): FooterItem[] {
  const items: FooterItem[] = []
  if (options.byline) {
    items.push({ tag: 'span', className: 'bc-frame-byline', text: options.byline })
  }
  if (options.source) {
    items.push({
      tag: 'span',
      className: SOURCE_CLASS,
      text: options.source,
      prefix: 'Source: ',
      suffix: options.mapCredit ? `\u00A0· ${options.mapCredit}` : undefined,
      href: options.sourceUrl || undefined,
    })
  }
  else if (options.mapCredit) {
    items.push({ tag: 'span', className: SOURCE_CLASS, text: options.mapCredit })
  }
  if (options.getTheData && options.data) {
    items.push({
      tag: 'span',
      className: 'bc-frame-get-the-data',
      text: 'Get the data',
      href: `data:text/csv;charset=utf-8,${encodeURIComponent(chartDataToCsv(options.data))}`,
      download: 'data.csv',
    })
  }
  return items
}

/** Draws the chart again, once at most, if its painted header or footer does not have the height the plot left for it. */
export function redrawOnFrameChange(container: HTMLElement, redraw: () => void): void {
  const host = container as FrameHost
  host.bcRedraw = () => {
    host.bcRedraw = undefined
    redraw()
  }
}

/** Keeps the footer from getting shorter than it is, whatever is written in it next. */
export function keepFooterRoom(container: HTMLElement): void {
  const footer = container.querySelector<HTMLElement>('.bc-frame-footer')
  if (!footer) {
    return
  }
  // The padding depends on the theme, which is only set after the render.
  footer.style.boxSizing = 'content-box'
  const { height } = getComputedStyle(footer)
  footer.style.minHeight = height
}

/** Keeps the lines of the source where they are, and so the scene buttons below them, whatever is written there next. */
export function keepSourceRoom(container: HTMLElement): void {
  const left = container.querySelector<HTMLElement>('.bc-frame-footer-left')
  if (!left) {
    return
  }
  const { width, height } = getComputedStyle(left)
  left.style.minWidth = `min(${width}, 100%)`
  left.style.minHeight = height
}

/** Writes the source line of a drawn frame again, or removes it once there is nothing to credit. */
export function updateSourceLine(container: HTMLElement, options: FrameOptions): void {
  const host = container as FrameHost
  host.bcCheckFooter?.()
  container.querySelector(`.${SOURCE_CLASS}`)?.remove()
  const items = buildFooterLeftItems(options)
  const item = items.find(({ className }) => className === SOURCE_CLASS)
  if (!item) {
    return
  }
  const line = document.createElement(item.tag)
  line.className = SOURCE_CLASS
  fillFooterLeftItem.call(line, item)
  const byline = container.querySelector('.bc-frame-byline')
  if (byline) {
    byline.after(line)
    return
  }
  container.querySelector('.bc-frame-footer-left')?.prepend(line)
}

function chartDataToCsv(data: ChartData): string {
  const series = data.series ?? [{ name: 'Value', values: data.values }]
  const textColumns = data.textColumns ?? []
  return d3.csvFormatRows([
    ['Label', ...series.map(s => s.name), ...textColumns.map(c => c.name)],
    ...data.labels.map((label, i) => [label, ...series.map(s => s.values[i]), ...textColumns.map(c => c.values[i])].map(v => String(v ?? ''))),
  ])
}

const CREDIT_LOGO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48.042969 90.607422" width="10" height="18" style="vertical-align:-3px;margin-right:3px"><path fill="currentColor" opacity="0.55" d="M 20.042969 34.607422 A 28 28 0 0 1 23.072266 34.779297 A 28 28 0 0 0 20.042969 34.607422 z M 23.34375 34.810547 A 28 28 0 0 1 26.171875 35.292969 A 28 28 0 0 0 23.34375 34.810547 z M 16.570312 34.84375 A 28 28 0 0 0 15.474609 35.033203 A 28 28 0 0 1 16.570312 34.84375 z M 26.390625 35.341797 A 28 28 0 0 1 29.316406 36.189453 A 28 28 0 0 0 26.390625 35.341797 z M 13.128906 35.511719 A 28 28 0 0 0 11.904297 35.873047 A 28 28 0 0 1 13.128906 35.511719 z M 29.373047 36.210938 A 28 28 0 0 1 32.103516 37.347656 A 28 28 0 0 0 29.373047 36.210938 z M 9.7832031 36.609375 A 28 28 0 0 0 8.5820312 37.117188 A 28 28 0 0 1 9.7832031 36.609375 z M 32.392578 37.486328 A 28 28 0 0 1 34.939453 38.90625 A 28 28 0 0 0 32.392578 37.486328 z M 6.5742188 38.128906 A 28 28 0 0 0 5.4511719 38.765625 A 28 28 0 0 1 6.5742188 38.128906 z M 35.041016 38.966797 A 28 28 0 0 1 37.523438 40.738281 A 28 28 0 0 0 35.041016 38.966797 z M 3.5273438 40.080078 A 28 28 0 0 0 2.5761719 40.771484 A 28 28 0 0 1 3.5273438 40.080078 z M 37.658203 40.851562 A 28 28 0 0 1 39.804688 42.783203 A 28 28 0 0 0 37.658203 40.851562 z M 40.011719 42.990234 A 28 28 0 0 1 42.013672 45.251953 A 28 28 0 0 0 40.011719 42.990234 z M 42.013672 45.251953 A 28 28 0 0 1 20.042969 56 A 28 28 0 0 1 14.232422 55.3125 A 16 16 0 0 1 16 62.607422 A 16 16 0 0 1 0 78.607422 L 0 82.121094 A 28 28 0 0 0 20.042969 90.607422 A 28 28 0 0 0 48.042969 62.607422 A 28 28 0 0 0 42.013672 45.251953 z M 1.3007812 46.667969 A 16 16 0 0 1 1.6191406 46.697266 A 16 16 0 0 0 1.3007812 46.667969 z M 4.2558594 47.189453 A 16 16 0 0 1 4.4355469 47.242188 A 16 16 0 0 0 4.2558594 47.189453 z "/><path fill="currentColor" opacity="0.85" d="M 6.0637516 38.376047 A 28 28 0 0 1 20.042969 34.615234 A 28 28 0 0 1 42.013672 45.259765 A 28 28 0 0 0 48.042969 28.007812 A 28 28 0 0 0 20.042969 0.0078125 A 28 28 0 0 0 0 8.4941407 L 0 16.007812 A 12 12 0 0 1 12 28.007812 A 12 12 0 0 1 6.0613693 38.364443 "/><path fill="currentColor" d="M 20.042969 34.607422 A 28 28 0 0 0 5.0878906 38.970703 A 28 28 0 0 1 6.0644531 38.376953 L 6.0605469 38.365234 A 12 12 0 0 1 0 40.007812 L 0 43.09375 L 0 43.101562 L 0 46.607422 A 16 16 0 0 1 2.8847656 46.873047 A 16 16 0 0 1 2.9199219 46.878906 A 16 16 0 0 1 5.7011719 47.662109 A 16 16 0 0 1 5.7324219 47.673828 A 16 16 0 0 1 8.3300781 48.955078 A 16 16 0 0 1 8.3398438 48.958984 A 16 16 0 0 1 8.3457031 48.962891 A 16 16 0 0 1 10.662109 50.6875 A 16 16 0 0 1 10.697266 50.71875 A 16 16 0 0 1 12.660156 52.837891 A 16 16 0 0 1 12.667969 52.845703 A 16 16 0 0 1 12.673828 52.855469 A 16 16 0 0 1 14.228516 55.306641 A 16 16 0 0 1 14.232422 55.3125 A 28 28 0 0 0 20.042969 56 A 28 28 0 0 0 42.013672 45.251953 A 28 28 0 0 0 20.042969 34.607422 z M 4.7695312 39.177734 A 28 28 0 0 0 2.5390625 40.798828 A 28 28 0 0 1 4.7695312 39.177734 z M 2.1816406 41.091797 A 28 28 0 0 0 0.11914062 42.984375 A 28 28 0 0 1 2.1816406 41.091797 z "/></svg>'

function buildFooterRightItems(): FooterItem[] {
  return [{
    tag: 'a',
    className: 'bc-frame-credit',
    text: 'Blueprint Chart',
    html: CREDIT_LOGO_SVG + 'Blueprint Chart',
    href: import.meta.env.BASE_URL,
    target: '_blank',
    rel: 'noopener noreferrer',
  }]
}

// Frame height kept free for the chart body when the header is clamped (#31).
const MIN_BODY_H = 80

const CLAMPABLE = '.bc-frame-title, .bc-frame-description'

function lineHeightOf(el: HTMLElement): number {
  const cs = getComputedStyle(el)
  const lineHeight = parseFloat(cs.lineHeight)
  return Number.isFinite(lineHeight) ? lineHeight : parseFloat(cs.fontSize) * 1.2
}

function unclampHeader(header: HTMLElement) {
  header.querySelectorAll<HTMLElement>(CLAMPABLE).forEach((el) => {
    el.style.removeProperty('display')
    el.style.removeProperty('-webkit-box-orient')
    el.style.removeProperty('-webkit-line-clamp')
    el.style.removeProperty('overflow')
  })
}

/**
 * Clamp the header's title and description to the lines that fit in `budget`
 * pixels, ellipsizing the last visible line, so the footer and the chart body
 * always keep their room in a constrained frame (#31). The title keeps one line
 * whatever the budget.
 */
function clampHeader(header: HTMLElement, budget: number) {
  const items = [...header.querySelectorAll<HTMLElement>(CLAMPABLE)]
  const chrome = header.offsetHeight - items.reduce((sum, el) => sum + el.offsetHeight, 0)
  let remaining = budget - chrome
  for (const el of items) {
    const minLines = el.matches('.bc-frame-title') ? 1 : 0
    const fittingLines = Math.floor(remaining / lineHeightOf(el))
    const lines = Math.max(fittingLines, minLines)
    if (lines < 1) {
      el.style.display = 'none'
      continue
    }
    el.style.display = '-webkit-box'
    el.style.setProperty('-webkit-box-orient', 'vertical')
    el.style.setProperty('-webkit-line-clamp', String(lines))
    el.style.overflow = 'hidden'
    remaining -= el.offsetHeight
  }
}

/**
 * Expand a CSS `padding` shorthand to its four sides. The stylesheet feeds each
 * side into a separate shorthand slot, so a raw multi-value string would build
 * an over-long declaration that the browser rejects outright.
 */
export function expandPaddingShorthand(padding: string): [string, string, string, string] {
  const [top, right = top, bottom = top, left = right] = padding.trim().split(/\s+/)
  return [top, right, bottom, left]
}

export function createFrame(
  container: HTMLElement,
  options?: FrameOptions | null,
): FrameElements {
  // null = explicitly frameless: render chart content directly into container
  if (options === null) {
    return { wrapper: container, header: container, body: container, footer: container }
  }
  const resolvedOptions: FrameOptions = options ?? {}
  const chart = new FrameChart(d3.select(container))
  chart.draw({
    headerItems: buildHeaderItems(resolvedOptions),
    footerLeftItems: buildFooterLeftItems(resolvedOptions),
    footerRightItems: buildFooterRightItems(),
  })

  const wrapper = container.querySelector('.bc-frame') as HTMLElement
  const header = wrapper.querySelector('.bc-frame-header') as HTMLElement
  const body = wrapper.querySelector('.bc-frame-body') as HTMLElement
  const note = wrapper.querySelector('.bc-frame-note') as HTMLElement
  const footer = wrapper.querySelector('.bc-frame-footer') as HTMLElement
  const host = container as FrameHost
  host.bcCheckFooter = undefined

  if (resolvedOptions.padding) {
    wrapper.style.setProperty('--bc-frame-padding', resolvedOptions.padding)
    const [top, right, bottom, left] = expandPaddingShorthand(resolvedOptions.padding)
    wrapper.style.setProperty('--bc-frame-padding-top', top)
    wrapper.style.setProperty('--bc-frame-padding-right', right)
    wrapper.style.setProperty('--bc-frame-padding-bottom', bottom)
    wrapper.style.setProperty('--bc-frame-padding-left', left)
  }

  if (resolvedOptions.transparentBackground) {
    wrapper.style.setProperty('--bc-frame-bg', 'transparent')
  }

  if (resolvedOptions.note) {
    note.textContent = resolvedOptions.note
  }
  else {
    note.style.display = 'none'
  }

  // Auto-detect constrained-height mode: if the container has an explicit
  // aspect-ratio or is a flex column, apply the constrained class.
  // In constrained mode the body spans the full frame (position: absolute;
  // inset: 0) so its size never changes. We store header/footer heights on
  // the body so createCanvas can add them to the chart margins — this keeps
  // chart content below the header and above the footer without affecting
  // the SVG element size.
  if (container.isConnected) {
    // Clear any clamp left by a previous constrained render first, so both
    // the mode check below and the header measurement see the full header.
    unclampHeader(header)
    const cs = getComputedStyle(container)
    const hasAspect = cs.aspectRatio && cs.aspectRatio !== 'auto' && cs.aspectRatio !== ''
    const isFlexCol = cs.display === 'flex' && cs.flexDirection === 'column'
    if (hasAspect || isFlexCol) {
      // Measure BEFORE adding constrained class — elements are still in
      // normal flow with the correct container width.
      let headerH = header.offsetHeight
      const footerH = footer.offsetHeight
      const measureNote = () => note.style.display !== 'none' ? note.offsetHeight : 0
      const ownFooterH = footerH + measureNote()
      // Scene buttons only reach the footer after createFrame returns, so
      // expect it to grow as much as in the previous render.
      const reservedFooterH = ownFooterH + (host.bcFooterGrowth ?? 0)
      // A long wrapped title can eat the whole constrained frame, pushing the
      // footer onto the header text and leaving no room for the chart (#31).
      const headerGrowth = host.bcHeaderGrowth ?? 0
      const headerBudget = container.clientHeight - reservedFooterH - MIN_BODY_H - headerGrowth
      if (headerH > headerBudget) {
        clampHeader(header, headerBudget)
        headerH = header.offsetHeight
      }
      const reservedHeaderH = headerH + headerGrowth
      wrapper.classList.add('bc-frame--constrained')
      // Header is read live each render so the chart area shrinks when the
      // header grows and expands again when it shrinks. stableTop in
      // computeMarginDelta keeps axes from sliding during the transition.
      body.dataset.headerH = String(reservedHeaderH)
      body.dataset.footerH = String(reservedFooterH)
      wrapper.style.setProperty('--bc-footer-h', `${footerH}px`)
      host.bcCheckFooter = () => requestAnimationFrame(() => {
        if (!wrapper.isConnected) {
          return
        }
        wrapper.style.setProperty('--bc-footer-h', `${footer.offsetHeight}px`)
        const paintedFooterH = footer.offsetHeight + measureNote()
        host.bcFooterGrowth = paintedFooterH - ownFooterH
        host.bcHeaderGrowth = header.offsetHeight - headerH
        if (paintedFooterH !== reservedFooterH || header.offsetHeight !== reservedHeaderH) {
          host.bcRedraw?.()
        }
      })
      host.bcCheckFooter()
    }
  }

  return { wrapper, header, body, footer }
}
