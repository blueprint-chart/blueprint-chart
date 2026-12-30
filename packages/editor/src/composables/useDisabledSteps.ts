import { useDataTable } from '@/stores/dataTable'
import { useUnparsedCode } from '@/stores/unparsedCode'
import { useScenes } from '@/stores/scenes'
import { hasDatalessFrame } from '@/utils/chart/chartRender'
import { getChart } from '@blueprint-chart/lib'
import { readBaseRenderSnapshot } from './useChartPreview'

/** The wizard steps that stay closed while there is nothing to draw. An unknown type or a syntax error leaves Visualize open, to fix the code there. */
export function useDisabledSteps() {
  const { rows } = useDataTable()
  const { scenes } = useScenes()
  const { unparsedCode } = useUnparsedCode()

  return computed(() => {
    if (unparsedCode.value !== null) {
      return [2]
    }
    const hasSceneData = scenes.value.some(scene => scene.data)
    const hasData = rows.value.length > 0 || hasSceneData
    const snapshot = readBaseRenderSnapshot()
    const canDraw = hasData || hasDatalessFrame(snapshot)
    if (!canDraw) {
      return [1, 2]
    }
    const isKnownType = getChart(snapshot.chartType) !== undefined
    return isKnownType ? [] : [2]
  })
}
