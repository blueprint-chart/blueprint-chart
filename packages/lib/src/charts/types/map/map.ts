import type { ChartData, ChartOptions, Margin } from '../../types'
import { createCanvas } from '../../canvas/canvas'
import { contrastTextColor, resolveBackgroundColor } from '../../contrast'
import { createFrame } from '../../frame/frame'
import { setCachedChart } from '../../transition-cache'
import type { MapContainer } from './a11y'
import { addAnnotationList } from './annotations'
import { creditFrame } from './attribution'
import { readMapConfig } from './config'
import { isExplorable } from './context'
import { drawMap } from './draw'
import { findMarks, NO_PRIOR_MARKS } from './flight'
import { withoutLeftOff } from './left-off'
import { readNotice } from './notices'
import { canFollowShape } from './plot-room'
import { prepareReader } from './reader-moves'
import { lastStages, type MapStage } from './stage'
import './patterns'
import './scale-bar'
import './tiles/buildings'

export { retryMap } from './draw'
export { mapLonLatAt } from './reader-moves'

const NO_MARGIN: Margin = { top: 0, right: 0, bottom: 0, left: 0 }

/** Ignores the theme of a frameless map, which does not get its class: only the surface tells. */
function isPageDark(svg: SVGSVGElement, { frame, theme }: ChartOptions): boolean {
  if (frame !== null && theme === 'dark') {
    return true
  }
  const ground = resolveBackgroundColor(svg)
  return contrastTextColor(ground) === '#fff'
}

export function render(
  container: MapContainer,
  data: ChartData,
  options: ChartOptions = {},
  transition = false,
): void {
  const prior = transition ? findMarks(container) : NO_PRIOR_MARKS
  const noticeLines = readNotice(container)
  container.replaceChildren()
  delete container.bcMapParts
  const config = readMapConfig(options)
  const frame = creditFrame(options.frame, config)
  const { body } = createFrame(container, frame)
  container.bcMapCredit = frame?.mapCredit
  const hasListInside = frame !== null && addAnnotationList(container, body, options.annotations)
  const hasFreeHeight = canFollowShape(body, options, config)
  const canvas = createCanvas(body, NO_MARGIN)
  canvas.svg.classList.add('bc-map')
  config.isPageDark = isPageDark(canvas.svg, options)
  config.isDark = config.isPageDark
  const mappedData = withoutLeftOff(data, options.leaveOff)
  const stage: MapStage = { container, ...canvas, data: mappedData, config, options, drawCount: 0, noticeLines, hasListInside, hasFreeHeight, isFlying: false }
  if (isExplorable(stage)) {
    canvas.svg.setAttribute('role', 'group')
  }
  lastStages.set(container, stage)
  prepareReader(stage, transition)
  drawMap(stage, transition, prior)
  setCachedChart(container, { chartType: 'map' })
}
