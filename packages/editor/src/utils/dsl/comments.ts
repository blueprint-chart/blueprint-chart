const STRING_OR_COMMENT = /"(?:\\.|[^"\\])*"|\/\*[\s\S]*?\*\/|\/\/.*/g
const STRING_COMMENT_OR_BRACE = new RegExp(`${STRING_OR_COMMENT.source}|[{}]`, 'g')
const PROPERTY_KEY = /^(?:"((?:\\.|[^"\\])*)"|([\w#-]+))\s*=/
const TABULAR_LABEL = /^([^\t{}="]+)\t/
const KEYWORD = /^[\w-]+/
const INDENT = /^\s*/
// Stands for a newline inside a quoted value or a block comment, so each stays on one line while splitting.
const INNER_NEWLINE = '\u0000'

interface CodeLine {
  text: string
  code: string
  /** Comments at the end of the line. */
  inline: string[]
  /** Comments on the lines above. */
  above: string[]
}

interface Statement {
  code: string
  /** Index of its line. */
  index: number
  /** Index of the line that closes the block. */
  end?: number
  children: Statement[]
}

type Identify = (statement: Statement) => string | undefined

function joinTokens(text: string): string {
  return text.replace(STRING_OR_COMMENT, token => token.replaceAll('\n', INNER_NEWLINE))
}

function splitComments(text: string): { code: string, comments: string[] } {
  const comments: string[] = []
  const stripped = text.replace(STRING_OR_COMMENT, (token) => {
    if (token.startsWith('"')) {
      return token
    }
    comments.push(token)
    return ''
  })
  return { code: stripped.trim(), comments }
}

/** Puts the content of a block and its closing brace on their own lines. */
function splitBlocks(text: string): string {
  return text.replace(STRING_COMMENT_OR_BRACE, (token, offset: number) => {
    if (token !== '{' && token !== '}') {
      return token
    }
    const lineStart = text.lastIndexOf('\n', offset) + 1
    const lineEnd = text.indexOf('\n', offset)
    const before = text.slice(lineStart, offset)
    const after = text.slice(offset + 1, lineEnd === -1 ? undefined : lineEnd)
    const lead = token === '}' && before.trim() ? '\n' : ''
    const trail = splitComments(after).code ? '\n' : ''
    return lead + token + trail
  })
}

function splitLines(text: string): string[] {
  const joined = joinTokens(text)
  return splitBlocks(joined).split('\n')
}

function readLines(texts: string[]): { lines: CodeLine[], below: string[] } {
  const lines: CodeLine[] = []
  let above: string[] = []
  for (const text of texts) {
    const { code, comments } = splitComments(text)
    if (code) {
      lines.push({ text, code, inline: comments, above })
      above = []
    }
    else if (comments.length) {
      above.push(text)
    }
  }
  return { lines, below: above }
}

function readStatements(lines: CodeLine[]): Statement[] {
  const root: Statement = { code: '', index: -1, children: [] }
  const open = [root]
  lines.forEach(({ code }, index) => {
    const parent = open[open.length - 1]
    if (code.startsWith('}')) {
      if (parent !== root) {
        parent.end = index
        open.pop()
      }
      return
    }
    const statement: Statement = { code, index, children: [] }
    parent.children.push(statement)
    if (code.endsWith('{')) {
      open.push(statement)
    }
  })
  return root.children
}

function contentOf({ code, children }: Statement): string {
  return [code, ...children.map(contentOf)].join('\n')
}

function propertyKeyOf({ code }: Statement): string | undefined {
  const property = code.match(PROPERTY_KEY)
  const label = code.match(TABULAR_LABEL)
  return property?.[1] ?? property?.[2] ?? label?.[1].trim()
}

function blockHeaderOf(statement: Statement): string | undefined {
  const isProperty = propertyKeyOf(statement) !== undefined
  return isProperty ? undefined : statement.code.replace(/\s*\{$/, '').replace(/\s+/g, ' ')
}

function blockKeywordOf(statement: Statement): string | undefined {
  return blockHeaderOf(statement)?.match(KEYWORD)?.[0]
}

// From the surest to the loosest: a block can change its content, then its name or type.
const IDENTITIES: Identify[] = [contentOf, propertyKeyOf, blockHeaderOf, blockKeywordOf]

function pairStatements(oldStatements: Statement[], newStatements: Statement[]): Array<[Statement, Statement]> {
  const pairs: Array<[Statement, Statement]> = []
  let oldLeft = oldStatements
  let newLeft = newStatements
  for (const identify of IDENTITIES) {
    const candidates = new Map<string, Statement[]>()
    const lastToFirst = [...newLeft].reverse()
    for (const statement of lastToFirst) {
      const identity = identify(statement)
      if (identity !== undefined) {
        const sameIdentity = candidates.get(identity) ?? []
        sameIdentity.push(statement)
        candidates.set(identity, sameIdentity)
      }
    }
    const paired = new Set<Statement>()
    oldLeft = oldLeft.filter((statement) => {
      const identity = identify(statement)
      const match = identity === undefined ? undefined : candidates.get(identity)?.pop()
      if (match) {
        pairs.push([statement, match])
        paired.add(match)
      }
      return !match
    })
    newLeft = newLeft.filter(statement => !paired.has(statement))
  }
  return pairs
}

/** For the index of each old line that is still there, the index of its new line. */
function matchLines(oldStatements: Statement[], newStatements: Statement[], matches = new Map<number, number>()): Map<number, number> {
  for (const [oldStatement, newStatement] of pairStatements(oldStatements, newStatements)) {
    matches.set(oldStatement.index, newStatement.index)
    if (oldStatement.end !== undefined && newStatement.end !== undefined) {
      matches.set(oldStatement.end, newStatement.end)
    }
    matchLines(oldStatement.children, newStatement.children, matches)
  }
  return matches
}

function indentOf(text: string): string {
  return text.match(INDENT)?.[0] ?? ''
}

/** `newText` with the comments of `oldText` next to the lines they were written for. */
export function keepComments(oldText: string, newText: string): string {
  const old = readLines(splitLines(oldText))
  const hasComments = old.below.length > 0 || old.lines.some(({ above, inline }) => above.length > 0 || inline.length > 0)
  if (!hasComments) {
    return newText
  }

  const newBody = newText.trimEnd()
  const newTexts = splitLines(newBody)
  const { lines: newLines } = readLines(newTexts)
  const matches = matchLines(readStatements(old.lines), readStatements(newLines))
  const above: string[][] = Array.from({ length: newLines.length + 1 }, () => [])
  const texts = newLines.map(({ text }) => text)
  // Comments of removed lines wait here for the next line that is still there.
  let waiting: string[] = []
  old.lines.forEach((line, index) => {
    const match = matches.get(index)
    if (match === undefined) {
      const indent = indentOf(line.text)
      const inline = line.inline.map(comment => indent + comment)
      waiting.push(...line.above, ...inline)
      return
    }
    above[match].push(...waiting, ...line.above)
    waiting = []
    if (line.inline.length) {
      const { text, code } = newLines[match]
      const isUnchanged = line.code === code
      texts[match] = isUnchanged ? indentOf(text) + line.text.trim() : [text, ...line.inline].join(' ')
    }
  })
  above[newLines.length].push(...waiting, ...old.below)

  const output: string[] = []
  let index = 0
  for (const text of newTexts) {
    if (text.trim()) {
      output.push(...above[index], texts[index])
      index++
    }
    else {
      output.push(text)
    }
  }
  output.push(...above[newLines.length])
  const ending = newText.slice(newBody.length)
  return (output.join('\n') + ending).replaceAll(INNER_NEWLINE, '\n')
}
