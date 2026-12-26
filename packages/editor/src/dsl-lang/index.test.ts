import { EditorState } from '@codemirror/state'
import { syntaxTree } from '@codemirror/language'
import { classHighlighter, highlightTree } from '@lezer/highlight'
import { bpcLanguage } from '.'

describe('bpcLanguage', () => {
  it('returns a LanguageSupport instance', () => {
    const lang = bpcLanguage()
    expect(lang).toBeDefined()
    expect(lang.language).toBeDefined()
  })

  it('colours keywords through the lib parser', () => {
    const state = EditorState.create({ doc: 'chart line {\n}', extensions: [bpcLanguage()] })
    const tree = syntaxTree(state)
    const classes: string[] = []
    highlightTree(tree, classHighlighter, (_from, _to, cls) => classes.push(cls))
    expect(classes).toContain('tok-keyword')
  })
})
