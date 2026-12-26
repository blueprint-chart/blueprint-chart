import { bpcLines, escapeHtml, type Piece } from './highlight'

export interface CodeFrame {
  file: string
  source: string
  typed?: number
  caret?: boolean
  focus?: [number, number]
}

const DOT = '<span class="bc-code__bar__dot"></span>'
const CARET = '<span class="bc-code__body__line__caret"></span>'

function renderPiece({ text, classes }: Piece): string {
  const escaped = escapeHtml(text)
  return classes ? `<span class="${classes}">${escaped}</span>` : escaped
}

function lineClass(number: number, focus?: [number, number]): string {
  if (!focus) {
    return 'bc-code__body__line'
  }
  const [first, last] = focus
  const inside = number >= first && number <= last
  const modifier = inside ? 'focus' : 'dim'
  return `bc-code__body__line bc-code__body__line--${modifier}`
}

export function renderCode(frame: CodeFrame): string {
  const { file, source, caret, focus } = frame
  const wanted = frame.typed ?? source.length
  const typed = Math.min(Math.max(wanted, 0), source.length)
  const lines = bpcLines(source, typed)
  const lastLine = lines.length
  const anchor = Math.min(focus?.[1] ?? lastLine, lastLine)
  const rows = lines.map((pieces, index) => {
    const number = index + 1
    const text = pieces.map(renderPiece).join('')
    const caretHtml = caret && number === lastLine ? CARET : ''
    const numberHtml = `<span class="bc-code__body__line__number">${number}</span>`
    const textHtml = `<span class="bc-code__body__line__text">${text}</span>`
    const classes = lineClass(number, focus)
    return `<div class="${classes}">${numberHtml}${textHtml}${caretHtml}</div>`
  })
  const tab = `<span class="bc-code__bar__tab">${escapeHtml(file)}</span>`
  const bar = `<div class="bc-code__bar">${DOT.repeat(3)}${tab}</div>`
  const body = `<div class="bc-code__body" style="--bc-code-anchor: ${anchor}">${rows.join('')}</div>`
  return `<div class="bc-code">${bar}${body}</div>`
}
