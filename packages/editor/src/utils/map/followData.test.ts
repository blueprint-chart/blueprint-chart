import { parseData } from '@blueprint-chart/lib'
import type { LayerConfig } from '@blueprint-chart/lib'
import { defaultColumn, followData } from './followData'

const OLD_DATA = 'series = "2022","2023"\n"France" = 1,2\n"Spain" = 3,4'
const NEW_DATA = 'series = "2024","2025"\n"France" = 5,6\n"Spain" = 7,8'

function regions(value: string): LayerConfig {
  return { kind: 'regions', props: { value } }
}

function symbols(size: string): LayerConfig {
  return { kind: 'symbols', props: { size } }
}

describe('defaultColumn', () => {
  it.each([
    ['the first number column', 'series = "Region","Rate","Total"\n"France" = "Europe",1,2', 'Rate'],
    ['nothing for a single column', 'series = "Rate"\n"France" = 1', ''],
    ['nothing without a number column', 'series = "Region","City"\n"France" = "Europe","Paris"', ''],
  ])('is %s', (_, data, column) => {
    const chartData = parseData(data)
    expect(defaultColumn(chartData)).toBe(column)
  })
})

describe('followData', () => {
  function followColumn(column: string, previousData: string, data: string) {
    const [layers] = followData([{ layers: [regions(column)], previousData, data }])
    return layers?.[0].props.value
  }

  it('takes the first number column when the column is gone', () => {
    expect(followColumn('2023', OLD_DATA, NEW_DATA)).toBe('2024')
  })

  it.each([
    ['a number column', '2023', OLD_DATA, 'series = "2022","Total"\n"France" = 1,2\n"Spain" = 3,4', 'Total'],
    ['a text column', 'Region', 'series = "Rate","Region"\n"France" = 1,"Europe"', 'series = "Rate","Continent"\n"France" = 1,"Europe"', 'Continent'],
  ])('follows %s that has another name', (_, column, previousData, data, expected) => {
    expect(followColumn(column, previousData, data)).toBe(expected)
  })

  it('follows a column when the first row stops being the header, and back', () => {
    const withoutHeader = 'series = "Column 2","Column 3"\n"Country" = 2022,2023\n"France" = 1,2\n"Spain" = 3,4'
    expect(followColumn('2023', OLD_DATA, withoutHeader)).toBe('Column 3')
    expect(followColumn('Column 3', withoutHeader, OLD_DATA)).toBe('2023')
  })

  it.each([
    ['other rows', 'series = "2024","2025"\n"Italy" = 1,2\n"Japan" = 3,4'],
    ['another number of columns', 'series = "2024","2025","2026"\n"France" = 1,2,3\n"Spain" = 3,4,5'],
    ['no rows', 'series = "2024","2025"'],
  ])('does not take data with %s for the same column', (_, data) => {
    expect(followColumn('2023', OLD_DATA, data)).not.toBe('2025')
  })

  it('leaves a scene that inherits its layers without any', () => {
    const chart = { layers: [regions('2023')], previousData: OLD_DATA, data: NEW_DATA }
    expect(followData([chart, {}])).toEqual([[regions('2024')], undefined])
  })

  it('reads a scene without data on the data of the scene before it', () => {
    const chart = { layers: [regions('2023')], previousData: OLD_DATA, data: OLD_DATA }
    const sceneWithData = { previousData: OLD_DATA, data: NEW_DATA }
    const sceneWithoutData = { layers: [symbols('2023')] }
    expect(followData([chart, sceneWithData, sceneWithoutData])).toEqual([
      [regions('2023')],
      [regions('2024')],
      [symbols('2024')],
    ])
  })

  it('matches two alike layers in their order', () => {
    const chart = { layers: [symbols('2022'), symbols('2023')], previousData: OLD_DATA, data: OLD_DATA }
    const sceneLayers = [{ kind: 'symbols', props: {} }, symbols('2022')]
    const scene = { layers: sceneLayers, previousData: OLD_DATA, data: 'series = "2023","2024"\n"France" = 5,6' }
    expect(followData([chart, scene])).toEqual([
      [symbols('2022'), symbols('2023')],
      [symbols('2023')],
    ])
  })
})
