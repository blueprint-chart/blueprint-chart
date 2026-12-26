import { LRLanguage, LanguageSupport, syntaxHighlighting } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import { classHighlighter } from '@lezer/highlight'
import { bpcParser } from '@blueprint-chart/lib'

// Shared CodeMirror theme for the BPC editor surface, wired to the app's design
// tokens. Lives here alongside bpcLanguage()/bpcHighlighter so any BPC editor
// surface (the main editor, a future read-only preview pane) reuses one theme.
// `--fst-clearance` is set by the surrounding layout (ChartEditPanel); the 9rem
// fallback covers standalone use.
export const bpcEditorTheme = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: 'var(--bc-tile-bg-elevated)',
    fontSize: '13px',
  },
  '.cm-scroller': { overflow: 'auto', lineHeight: '1.6' },
  '.cm-content': {
    fontFamily: 'var(--bs-font-monospace)',
    paddingBottom: 'var(--fst-clearance, 9rem)',
    caretColor: 'var(--bs-body-color)',
  },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--bs-body-color)' },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--bs-body-color) 4%, transparent)' },
  '.cm-activeLineGutter': { backgroundColor: 'color-mix(in srgb, var(--bs-body-color) 6%, transparent)' },
  '.cm-gutters': {
    backgroundColor: 'var(--bc-tile-bg-elevated)',
    color: 'color-mix(in srgb, var(--bs-body-color) 28%, transparent)',
    border: 'none',
  },
})

const bpcLang = LRLanguage.define({
  parser: bpcParser,
  languageData: {
    commentTokens: { line: '//' },
  },
})

export const bpcHighlighter = syntaxHighlighting(classHighlighter)

export function bpcLanguage(): LanguageSupport {
  return new LanguageSupport(bpcLang)
}
