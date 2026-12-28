import { describe, it, expect } from 'vitest'
import { removeForbiddenCharacters } from './standalone-svg'

describe('removeForbiddenCharacters', () => {
  it('keeps tabs, line breaks, accents and emoji', () => {
    const text = 'a\tb\nc\rd é 🎉'
    expect(removeForbiddenCharacters(text)).toBe(text)
  })

  it.each(['\u0000', '\u000B', '\u001F', '\uFFFE', '\uFFFF', '\uD800', '\uDC00'])('removes %j', (character) => {
    expect(removeForbiddenCharacters(`a${character}b`)).toBe('ab')
  })
})
