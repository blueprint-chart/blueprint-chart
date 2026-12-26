import type { LRParser } from '@lezer/lr'
import { classHighlighter, highlightTree, styleTags, tags as t } from '@lezer/highlight'
// @ts-expect-error generated Lezer parser, no types
import { parser } from './bpc-parser.js'

export interface BpcSpan {
  from: number
  to: number
  classes: string
}

export const bpcParser: LRParser = parser.configure({
  props: [
    styleTags({
      'chart': t.keyword,
      'data': t.keyword,
      'colorize': t.keyword,
      'highlight': t.keyword,
      'area-fill': t.keyword,
      'overlay': t.keyword,
      'annotation': t.keyword,
      'range': t.keyword,
      'note': t.keyword,
      'series': t.keyword,
      'scene': t.keyword,
      'transform': t.keyword,
      'Identifier': t.variableName,
      'String': t.string,
      'Number': t.number,
      'Percentage': t.number,
      'Equals': t.operator,
      'LineComment': t.lineComment,
      'BlockComment': t.blockComment,
      '{ }': t.brace,
    }),
  ],
})

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export function bpcSpans(source: string): BpcSpan[] {
  const tree = bpcParser.parse(source)
  const spans: BpcSpan[] = []
  highlightTree(tree, classHighlighter, (from, to, classes) => {
    spans.push({ from, to, classes })
  })
  return spans
}

export function highlightBpc(source: string): string {
  let pos = 0
  let html = ''
  for (const { from, to, classes } of bpcSpans(source)) {
    const gap = source.slice(pos, from)
    const text = source.slice(from, to)
    html += `${escapeHtml(gap)}<span class="${classes}">${escapeHtml(text)}</span>`
    pos = to
  }
  const rest = source.slice(pos)
  return html + escapeHtml(rest)
}
