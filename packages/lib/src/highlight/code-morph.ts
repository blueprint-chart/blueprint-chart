import { bpcLines } from './highlight'

export interface Cell {
  line: number
  column: number
}

export interface MorphToken {
  text: string
  classes: string
  from?: Cell
  to?: Cell
}

export interface CodeMorph {
  tokens: MorphToken[]
  added: number[]
  previousLines: number
  sourceLines: number
}

interface Token {
  text: string
  classes: string
  cell: Cell
}

interface Line {
  text: string
  tokens: Token[]
}

type Pair = [number, number]

function lcs<T>(a: T[], b: T[], same: (x: T, y: T) => boolean): Pair[] {
  const emptyRow = () => new Array<number>(b.length + 1).fill(0)
  const table = Array.from({ length: a.length + 1 }, emptyRow)
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const skip = Math.max(table[i + 1][j], table[i][j + 1])
      table[i][j] = same(a[i], b[j]) ? table[i + 1][j + 1] + 1 : skip
    }
  }
  const pairs: Pair[] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (same(a[i], b[j])) {
      pairs.push([i, j])
      i++
      j++
    }
    else if (table[i + 1][j] >= table[i][j + 1]) {
      i++
    }
    else {
      j++
    }
  }
  return pairs
}

function toLines(source: string): Line[] {
  return bpcLines(source, source.length).map((pieces, index) => {
    const tokens: Token[] = []
    let column = 0
    for (const { text, classes = '' } of pieces) {
      const word = text.trim()
      if (word) {
        const indent = text.length - text.trimStart().length
        const cell = { line: index + 1, column: column + indent }
        tokens.push({ text: word, classes, cell })
      }
      column += [...text].length
    }
    const text = pieces.map(piece => piece.text).join('')
    return { text, tokens }
  })
}

function sameLine(x: Line, y: Line): boolean {
  return x.text === y.text
}

function sameToken(x: Token, y: Token): boolean {
  return x.classes === y.classes && x.text === y.text
}

function matchLines(before: Line[], after: Line[]): Pair[] {
  const shortest = Math.min(before.length, after.length)
  let head = 0
  while (head < shortest && sameLine(before[head], after[head])) {
    head++
  }
  let tail = 0
  while (tail < shortest - head && sameLine(before.at(-1 - tail)!, after.at(-1 - tail)!)) {
    tail++
  }
  const beforeMiddle = before.slice(head, before.length - tail)
  const afterMiddle = after.slice(head, after.length - tail)
  const prefix = Array.from({ length: head }, (_, index): Pair => [index, index])
  const middle = lcs(beforeMiddle, afterMiddle, sameLine).map(([i, j]): Pair => [i + head, j + head])
  const suffix = Array.from({ length: tail }, (_, index): Pair => {
    const offset = tail - index
    return [before.length - offset, after.length - offset]
  })
  return [...prefix, ...middle, ...suffix]
}

function morphRun(before: Token[], after: Token[]): MorphToken[] {
  const pairs = lcs(before, after, sameToken)
  const sources = new Map(pairs.map(([i, j]) => [j, before[i].cell]))
  const kept = new Set(pairs.map(([i]) => i))
  const leaving = before
    .filter((_, index) => !kept.has(index))
    .map(({ text, classes, cell }) => ({ text, classes, from: cell }))
  const staying = after.map(({ text, classes, cell }, index) => {
    const from = sources.get(index)
    return from ? { text, classes, from, to: cell } : { text, classes, to: cell }
  })
  return [...leaving, ...staying]
}

export function morphTokens(previous: string, source: string): CodeMorph {
  const before = toLines(previous)
  const after = toLines(source)
  const tokens: MorphToken[] = []
  const added: number[] = []
  const end: Pair = [before.length, after.length]
  const anchors = [...matchLines(before, after), end]
  let beforeStart = 0
  let afterStart = 0
  for (const [i, j] of anchors) {
    const run = after.slice(afterStart, j)
    const beforeTokens = before.slice(beforeStart, i).flatMap(line => line.tokens)
    const afterTokens = run.flatMap(line => line.tokens)
    const morphed = morphRun(beforeTokens, afterTokens)
    tokens.push(...morphed)
    const paired = new Set(morphed.filter(token => token.from && token.to).map(token => token.to!.line))
    const numbers = run.map((_, index) => afterStart + index + 1)
    added.push(...numbers.filter(number => !paired.has(number)))
    if (i < before.length) {
      const anchored = morphRun(before[i].tokens, after[j].tokens)
      tokens.push(...anchored)
    }
    beforeStart = i + 1
    afterStart = j + 1
  }
  return { tokens, added, previousLines: before.length, sourceLines: after.length }
}
