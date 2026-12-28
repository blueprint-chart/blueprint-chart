import { useDataTable } from '@/stores/dataTable'
import { useScenes } from '@/stores/scenes'
import { hasDatalessFrame } from '@/utils/chart/chartRender'
import { readBaseRenderSnapshot } from './useChartPreview'

/** The wizard steps that stay closed while neither the chart nor its scenes have anything to draw. */
export function useDisabledSteps() {
  const { rows } = useDataTable()
  const { scenes } = useScenes()

  return computed(() => {
    const hasSceneData = scenes.value.some(scene => scene.data)
    const hasData = rows.value.length > 0 || hasSceneData
    const canDraw = hasData || hasDatalessFrame(readBaseRenderSnapshot())
    return canDraw ? [] : [1, 2]
  })
}
