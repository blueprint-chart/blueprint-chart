/** Ids that count what the page has rendered so far. */
const COUNTED_ID = /\bbc-(?:clip|conn-grad|description|arrow|map-pattern|map-gradient|overlay-stripes|overlay-mask|overlay-gaps)-\d+/g
const CSS_VARIABLE = /var\(\s*(--bc-[\w-]+)\s*,\s*(?:[^()]|\([^()]*\))*\)/g
/** Everything outside of the `Char` production of XML 1.0. */
const FORBIDDEN_CHARACTERS = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu
const FNV_OFFSET = 0x811C9DC5
const FNV_PRIME = 0x01000193

function hashText(text: string): string {
  let hash = FNV_OFFSET
  for (let index = 0; index < text.length; index += 1) {
    const mixed = hash ^ text.charCodeAt(index)
    hash = Math.imul(mixed, FNV_PRIME)
  }
  const unsigned = hash >>> 0
  return unsigned.toString(36)
}

/**
 * Makes the ids depend on the picture alone: the same chart always gives the
 * same file, and two different ones can still be inlined in the same page. Two
 * copies of one chart share their ids, so hiding the first can break the second.
 */
export function stabilizeIds(svg: string): string {
  const countedIds = new Set(svg.match(COUNTED_ID))
  const positions = new Map([...countedIds].map((id, position) => [id, position]))
  const renumber = (prefix: string) => svg.replace(COUNTED_ID, (id) => {
    const kind = id.replace(/\d+$/, '')
    return `${kind}${prefix}${positions.get(id)}`
  })
  const hash = hashText(renumber(''))
  return renumber(`${hash}-`)
}

/** A single character that XML forbids, even escaped, makes the whole picture unreadable. */
export function removeForbiddenCharacters(svg: string): string {
  return svg.replace(FORBIDDEN_CHARACTERS, '')
}

/** Writes the theme colors into a picture that leaves its stylesheet behind. Unknown variables keep their fallback. */
export function inlineThemeColors(svg: string, colorOf: (variable: string) => string | undefined): string {
  return svg.replace(CSS_VARIABLE, (reference, variable: string) => colorOf(variable) || reference)
}
