import { describe, it, expect } from 'vitest'
import { parseData } from './parse-data'

describe('parseData escaped labels', () => {
  it('keeps a row whose label contains an escaped double quote', () => {
    const raw = `"he said \\"hi\\"" = 10\n"plain" = 20`
    const data = parseData(raw)
    expect(data.labels).toEqual(['he said "hi"', 'plain'])
    expect(data.values).toEqual([10, 20])
  })

  it('keeps a row whose label contains an escaped newline', () => {
    const raw = `"two\\nlines" = 10\n"plain" = 20`
    const data = parseData(raw)
    expect(data.labels).toEqual(['two\nlines', 'plain'])
    expect(data.values).toEqual([10, 20])
  })

  it('keeps a row whose label contains an escaped backslash', () => {
    const raw = `"C:\\\\x" = 10`
    const data = parseData(raw)
    expect(data.labels).toEqual(['C:\\x'])
    expect(data.values).toEqual([10])
  })

  it('keeps an escaped label in a multi-series row', () => {
    const raw = `series = "A","B"\n"5\\" pipe" = 10,20`
    const data = parseData(raw)
    expect(data.labels).toEqual(['5" pipe'])
    expect(data.series![0].values).toEqual([10])
    expect(data.series![1].values).toEqual([20])
  })
})

describe('parseData series header', () => {
  it('does not split a series name on an inner comma', () => {
    const data = parseData('series = "Paris, France","Lyon"\n"x" = 1,2\n"y" = 3,4')
    expect(data.series!.map(s => s.name)).toEqual(['Paris, France', 'Lyon'])
    expect(data.series![0].values).toEqual([1, 3])
    expect(data.series![1].values).toEqual([2, 4])
  })

  it('reads a series name containing an escaped quote', () => {
    const data = parseData('series = "X \\"Q\\"","Y"\n"a" = 1,2')
    expect(data.series!.map(s => s.name)).toEqual(['X "Q"', 'Y'])
  })
})

describe('parseData multi-value cells', () => {
  it('keeps a row whose multi-value cell contains an escaped quote', () => {
    const raw = `series = "A","B"\n"r1" = "say \\"no\\"",2`
    const data = parseData(raw)
    expect(data.labels).toEqual(['r1'])
    expect(data.series![1].values).toEqual([2])
  })

  it('does not shred a multi-value cell on an inner comma', () => {
    const raw = `series = "A","B"\n"r1" = "a,b",2`
    const data = parseData(raw)
    expect(data.labels).toEqual(['r1'])
    expect(data.series![1].values).toEqual([2])
  })
})

describe('parseData empty labels', () => {
  it('keeps a row whose label is empty', () => {
    const data = parseData('"" = 12\n"B" = 8')
    expect(data.labels).toEqual(['', 'B'])
    expect(data.values).toEqual([12, 8])
  })

  it('keeps a multi-series row whose label is empty', () => {
    const data = parseData('series = "A","B"\n"" = 1,2')
    expect(data.labels).toEqual([''])
    expect(data.series![1].values).toEqual([2])
  })
})

describe('parseData legacy series header', () => {
  it('keeps a lone quoted name containing a comma as one series', () => {
    const data = parseData('series = "Paris, France"\n"x" = 1\n"y" = 3')
    expect(data.series!.map(s => s.name)).toEqual(['Paris, France'])
    expect(data.series![0].values).toEqual([1, 3])
  })

  it('reads a quoted cell of a single series as one cell', () => {
    const data = parseData('series = "Rate"\n"x" = "1,234"\n"y" = 3')
    expect(data.values).toEqual([undefined, 3])
  })

  it('keeps a lone name containing a comma when a cell is empty', () => {
    const data = parseData('series = "Paris, France"\n"x" = 1\n"y" = ""')
    expect(data.series).toEqual([{ name: 'Paris, France', values: [1, undefined] }])
  })

  it('still splits the legacy column list when the rows are legacy too', () => {
    const data = parseData('series = "A,B"\n"Jan" = "10,20"\n"Feb" = "30,40"')
    expect(data.series!.map(s => s.name)).toEqual(['A', 'B'])
    expect(data.series![0].values).toEqual([10, 30])
    expect(data.series![1].values).toEqual([20, 40])
  })
})

describe('parseData legacy rows shorter than the column list', () => {
  it('keeps every listed column, the missing ones empty', () => {
    const data = parseData('series = "A,B,C"\n"x" = "1,2"\n"y" = "4,5"')
    expect(data.series).toEqual([
      { name: 'A', values: [1, 4] },
      { name: 'B', values: [2, 5] },
      { name: 'C', values: [undefined, undefined] },
    ])
    expect(data.textColumns).toBeUndefined()
  })

  it.each([
    ['text cells', '"x" = "Paris, France"\n"y" = "Lyon, France"'],
    ['text and number cells', '"x" = "Paris, France"\n"y" = "1,2"'],
    ['one number per cell', '"x" = "1"\n"y" = "4"'],
    ['a cell without quotes', '"x" = "1,234"\n"y" = 7'],
    ['thousands separators', '"x" = "1,234"\n"y" = "67,500"'],
    ['more cells than names', '"x" = "1,2,3,4"\n"y" = "4,5"'],
  ])('keeps a lone name containing commas with %s', (_, rows) => {
    const data = parseData(`series = "City, region, country"\n${rows}`)
    expect(data.series!.map(s => s.name)).toEqual(['City, region, country'])
  })
})

describe('parseData repeated labels', () => {
  it('keeps a row whose label repeats an earlier one', () => {
    const data = parseData('"Alpha" = 42\n"Alpha" = 17\n"Beta" = 63\n"Alpha" = 8')
    expect(data.labels).toEqual(['Alpha', 'Alpha (2)', 'Beta', 'Alpha (3)'])
    expect(data.values).toEqual([42, 17, 63, 8])
  })

  it('keeps every cell of a multi-series row whose label repeats', () => {
    const data = parseData('series = "A","B"\n"Alpha" = 1,2\n"Alpha" = 3,4')
    expect(data.labels).toEqual(['Alpha', 'Alpha (2)'])
    expect(data.series![0].values).toEqual([1, 3])
    expect(data.series![1].values).toEqual([2, 4])
  })

  it('skips a number a literal label already took', () => {
    const data = parseData('"Alpha" = 1\n"Alpha (2)" = 2\n"Alpha" = 3')
    expect(data.labels).toEqual(['Alpha', 'Alpha (2)', 'Alpha (3)'])
    expect(data.values).toEqual([1, 2, 3])
  })
})

describe('text columns', () => {
  const raw = [
    'series = "GDP","Life","Continent"',
    '"France" = 44000, 82.3, "Europe"',
    '"Chad" = 1500, 52.8, Africa',
    '"Nowhere" = 10, 20, ""',
  ].join('\n')

  it('keeps a text column, quoted or bare', () => {
    expect(parseData(raw).textColumns).toEqual([
      { name: 'Continent', values: ['Europe', 'Africa', undefined] },
    ])
  })

  it('leaves series unchanged for existing charts', () => {
    const { series } = parseData(raw)
    expect(series!.map(s => s.name)).toEqual(['GDP', 'Life', 'Continent'])
    expect(series![2].values).toEqual([undefined, undefined, undefined])
  })

  it('omits textColumns when every column is numeric', () => {
    expect(parseData('series = "A","B"\n"x" = 1, 2').textColumns).toBeUndefined()
  })

  it('treats a mixed column as numeric', () => {
    expect(parseData('series = "A","B"\n"x" = 1, 2\n"y" = 3, "n/a"').textColumns).toBeUndefined()
  })
})
