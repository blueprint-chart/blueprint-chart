export interface EditedField {
  path: string
  /** Whether a single character was typed or deleted. */
  isLetter: boolean
}

function listLeaves(value: unknown, path = ''): [string, unknown][] {
  if (typeof value !== 'object' || value === null) {
    return [[path, value]]
  }
  return Object.entries(value).flatMap(([key, child]) => listLeaves(child, `${path}/${key}`))
}

function isOneLetterApart(text: string, otherText: string): boolean {
  const [short, long] = text.length < otherText.length ? [text, otherText] : [otherText, text]
  if (long.length - short.length !== 1) {
    return false
  }
  let index = 0
  while (index < short.length && short[index] === long[index]) {
    index++
  }
  return short.slice(index) === long.slice(index + 1)
}

/** The only value that differs between two states, or nothing when several do. */
export function findEditedField(before: object, after: object): EditedField | undefined {
  const oldLeaves = new Map(listLeaves(before))
  const newLeaves = new Map(listLeaves(after))
  const paths = [...new Set([...oldLeaves.keys(), ...newLeaves.keys()])]
  const edited = paths.filter(path => oldLeaves.get(path) !== newLeaves.get(path))
  if (edited.length !== 1) {
    return undefined
  }
  const [path] = edited
  const oldText = String(oldLeaves.get(path) ?? '')
  const newText = String(newLeaves.get(path) ?? '')
  return { path, isLetter: isOneLetterApart(oldText, newText) }
}
