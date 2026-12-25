import { numericColumns, parseData } from '@blueprint-chart/lib'
import { useChartConfig } from '@/stores/chartConfig'

/** The data columns a map layer can read. */
export function useMapColumns() {
  const { data } = useChartConfig()

  const chartData = computed(() => parseData(data.value))
  const textColumns = computed(() => (chartData.value.textColumns ?? []).map(({ name }) => name))
  const columns = computed(() => {
    // Two-column data loses its column name in BPC, so only an empty entry can point at it.
    const numeric = chartData.value.series ? numericColumns(chartData.value) : []
    return [...new Set([...numeric, ...textColumns.value])]
  })

  function columnOptions(emptyText: string) {
    const options = columns.value.map(name => ({ value: name, text: name }))
    return [{ value: '', text: emptyText }, ...options]
  }

  function isTextColumn(name: string): boolean {
    return textColumns.value.includes(name)
  }

  return { columns, columnOptions, isTextColumn }
}
