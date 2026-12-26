import { easeCubicInOut } from 'd3'
import { morphTokens, type Cell, type CodeMorph, type MorphToken } from './code-morph'
import { bpcLines, escapeHtml, type Piece } from './highlight'

export interface CodeFrame {
  file: string
  source: string
  previous?: string
  progress?: number
  typed?: number
  caret?: boolean
  focus?: [number, number]
  badge?: string
}

interface Phases {
  move: number
  leave: number
  enter: number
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

function renderNumber(number: number): string {
  return `<span class="bc-code__body__line__number">${number}</span>`
}

function renderBadge(badge?: string): string {
  return badge ? `<span class="bc-code__bar__badge">${escapeHtml(badge)}</span>` : ''
}

function renderCard({ file, badge }: CodeFrame, body: string): string {
  const tab = `<span class="bc-code__bar__tab">${escapeHtml(file)}</span>`
  const bar = `<div class="bc-code__bar">${DOT.repeat(3)}${tab}${renderBadge(badge)}</div>`
  return `<div class="bc-code">${bar}${body}</div>`
}

function round(value: number): number {
  return Number(value.toFixed(3))
}

function lerp(from: number, to: number, ratio: number): number {
  return from + (to - from) * ratio
}

function phasesAt(progress: number): Phases {
  const clamped = Math.min(Math.max(progress, 0), 1)
  const firstHalf = Math.min(1, 2 * clamped)
  const secondHalf = Math.max(0, 2 * clamped - 1)
  const move = easeCubicInOut(clamped)
  const leave = easeCubicInOut(firstHalf)
  const enter = easeCubicInOut(secondHalf)
  return { move, leave, enter }
}

function tokenCell({ from, to }: MorphToken, { move, enter }: Phases): Cell {
  if (from && to) {
    const column = lerp(from.column, to.column, move)
    const line = lerp(from.line, to.line, move)
    return { column, line }
  }
  if (from) {
    return from
  }
  const drop = 0.5 * (1 - enter)
  return { column: to!.column, line: to!.line + drop }
}

function tokenOpacity({ from, to }: MorphToken, { leave, enter }: Phases): number {
  if (from && to) {
    return 1
  }
  return from ? 1 - leave : enter
}

function renderToken(token: MorphToken, phases: Phases): string {
  const { column, line } = tokenCell(token, phases)
  const x = round(column)
  const y = round(line - 1)
  const opacity = round(tokenOpacity(token, phases))
  const translate = `translate(${x}ch, calc(${y} * var(--bc-code-line-height, 1.6em)))`
  const style = `transform: ${translate}; opacity: ${opacity}`
  const classes = ['bc-code__body__tokens__token', token.classes].filter(Boolean).join(' ')
  const text = escapeHtml(token.text)
  return `<span class="${classes}" style="${style}">${text}</span>`
}

function rowOpacity(number: number, { previousLines, sourceLines }: CodeMorph, { move }: Phases): number {
  if (number <= Math.min(previousLines, sourceLines)) {
    return 1
  }
  return number <= previousLines ? 1 - move : move
}

function renderRow(number: number, morph: CodeMorph, phases: Phases): string {
  const added = morph.added.includes(number)
  const opacity = round(rowOpacity(number, morph, phases))
  const enter = round(phases.enter)
  const modifier = added ? ' bc-code__body__line--added' : ''
  const tint = added ? `; --bc-code-enter: ${enter}` : ''
  const numberHtml = renderNumber(number)
  const textHtml = '<span class="bc-code__body__line__text"></span>'
  return `<div class="bc-code__body__line${modifier}" style="opacity: ${opacity}${tint}">${numberHtml}${textHtml}</div>`
}

function renderMorph(frame: CodeFrame, morph: CodeMorph): string {
  const phases = phasesAt(frame.progress ?? 1)
  const { previousLines, sourceLines } = morph
  const length = Math.max(previousLines, sourceLines)
  const rows = Array.from({ length }, (_, index) => renderRow(index + 1, morph, phases))
  const tokens = morph.tokens.map(token => renderToken(token, phases))
  const layer = `<div class="bc-code__body__tokens">${tokens.join('')}</div>`
  const interpolated = lerp(previousLines, sourceLines, phases.move)
  const anchor = round(interpolated)
  return `<div class="bc-code__body bc-code__body--morph" style="--bc-code-anchor: ${anchor}">${rows.join('')}${layer}</div>`
}

export function renderCode(frame: CodeFrame): string {
  const { source, previous, caret, focus } = frame
  if (previous !== undefined) {
    const morph = morphTokens(previous, source)
    const morphBody = renderMorph(frame, morph)
    return renderCard(frame, morphBody)
  }
  const wanted = frame.typed ?? source.length
  const typed = Math.min(Math.max(wanted, 0), source.length)
  const lines = bpcLines(source, typed)
  const lastLine = lines.length
  const anchor = Math.min(focus?.[1] ?? lastLine, lastLine)
  const rows = lines.map((pieces, index) => {
    const number = index + 1
    const text = pieces.map(renderPiece).join('')
    const caretHtml = caret && number === lastLine ? CARET : ''
    const numberHtml = renderNumber(number)
    const textHtml = `<span class="bc-code__body__line__text">${text}</span>`
    const classes = lineClass(number, focus)
    return `<div class="${classes}">${numberHtml}${textHtml}${caretHtml}</div>`
  })
  const body = `<div class="bc-code__body" style="--bc-code-anchor: ${anchor}">${rows.join('')}</div>`
  return renderCard(frame, body)
}
