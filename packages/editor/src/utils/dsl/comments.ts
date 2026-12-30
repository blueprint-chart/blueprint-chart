const STRING_OR_COMMENT = /"(?:\\.|[^"\\])*"|\/\*[\s\S]*?(?:\*\/|$)|\/\/.*/g
const PROPERTY_KEY = /^("(?:\\.|[^"\\])*"|[\w#-]+)\s*=/
// Stands for a newline inside a quoted value or a block comment, so each stays on one line while splitting.
const INNER_NEWLINE = '\u0000'

interface CodeLine {
  text: string
  code: string
  key: string
  /** Comments at the end of the line. */
  inline: string[]
  /** Comments on the lines above. */
  above: string[]
}

function joinTokens(text: string): string {
  return text.replace(STRING_OR_COMMENT, token => token.replaceAll('\n', INNER_NEWLINE))
}

function readLine(text: string): CodeLine {
  const inline: string[] = []
  const stripped = text.replace(STRING_OR_COMMENT, (token) => {
    if (token.startsWith('"')) {
      return token
    }
    inline.push(token)
    return ''
  })
  const code = stripped.trim()
  const key = code.match(PROPERTY_KEY)?.[1] ?? code
  return { text, code, key, inline, above: [] }
}

function readLines(text: string): { lines: CodeLine[], below: string[] } {
  const joined = joinTokens(text)
  const lines: CodeLine[] = []
  let above: string[] = []
  for (const raw of joined.split('\n')) {
    const line = readLine(raw)
    if (line.code) {
      lines.push({ ...line, above })
      above = []
    }
    else if (line.inline.length) {
      above.push(raw)
    }
  }
  return { lines, below: above }
}

/** For each old line, the index of the new line that replaces it, or -1 when it was removed. */
function matchLines(oldLines: CodeLine[], newLines: CodeLine[]): number[] {
  let start = 0
  while (start < oldLines.length && start < newLines.length && oldLines[start].code === newLines[start].code) {
    start++
  }
  let oldEnd = oldLines.length
  let newEnd = newLines.length
  while (oldEnd > start && newEnd > start && oldLines[oldEnd - 1].code === newLines[newEnd - 1].code) {
    oldEnd--
    newEnd--
  }

  const rows = oldEnd - start
  const columns = newEnd - start
  const common = Array.from({ length: rows + 1 }, () => new Uint32Array(columns + 1))
  for (let row = rows - 1; row >= 0; row--) {
    for (let column = columns - 1; column >= 0; column--) {
      const isSame = oldLines[start + row].key === newLines[start + column].key
      common[row][column] = isSame
        ? common[row + 1][column + 1] + 1
        : Math.max(common[row + 1][column], common[row][column + 1])
    }
  }

  const matches = oldLines.map((_, index) => {
    if (index < start) {
      return index
    }
    return index < oldEnd ? -1 : index - oldEnd + newEnd
  })
  let row = 0
  let column = 0
  while (row < rows && column < columns) {
    if (oldLines[start + row].key === newLines[start + column].key) {
      matches[start + row] = start + column
      row++
      column++
    }
    else if (common[row + 1][column] >= common[row][column + 1]) {
      row++
    }
    else {
      column++
    }
  }
  return matches
}

/** `newText` with the comments of `oldText` next to the lines they were written for. */
export function keepComments(oldText: string, newText: string): string {
  const old = readLines(oldText)
  const hasComments = old.below.length > 0 || old.lines.some(({ above, inline }) => above.length > 0 || inline.length > 0)
  if (!hasComments) {
    return newText
  }

  const { lines: newLines } = readLines(newText)
  const matches = matchLines(old.lines, newLines)
  const above: string[][] = Array.from({ length: newLines.length + 1 }, () => [])
  const texts = newLines.map(({ text }) => text)
  let next = 0
  old.lines.forEach((line, index) => {
    const match = matches[index]
    if (match === -1) {
      above[next].push(...line.above, ...line.inline)
      return
    }
    above[match].push(...line.above)
    if (line.inline.length) {
      const isUnchanged = line.code === newLines[match].code
      texts[match] = isUnchanged ? line.text : [newLines[match].text, ...line.inline].join(' ')
    }
    next = match + 1
  })
  above[newLines.length].push(...old.below)

  const output: string[] = []
  let index = 0
  const joined = joinTokens(newText.trimEnd())
  for (const text of joined.split('\n')) {
    if (text.trim()) {
      output.push(...above[index], texts[index])
      index++
    }
    else {
      output.push(text)
    }
  }
  output.push(...above[newLines.length])
  const ending = newText.slice(newText.trimEnd().length)
  return (output.join('\n') + ending).replaceAll(INNER_NEWLINE, '\n')
}
