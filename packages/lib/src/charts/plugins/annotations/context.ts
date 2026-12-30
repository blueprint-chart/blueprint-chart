import type * as d3 from 'd3'
import type { AnnotationSnapshot } from './snapshots'

// ---------------------------------------------------------------------------
// Annotation rendering context
// ---------------------------------------------------------------------------

/** Color of a text or line, and of the outline that keeps it readable. */
export interface Ink {
  color: string
  halo: string
}

/** Look of the lines, arrows and circles that cross marks of any color. */
export interface ConnectorStyle extends Ink {
  /** Unique to the chart: a marker takes the theme of the chart that defines it, and its id is shared by the page. */
  markerPrefix: string
}

export interface AnnotationContext {
  scaleX: d3.ScaleBand<string> | d3.ScalePoint<string> | d3.ScaleTime<number, number> | d3.ScaleLinear<number, number> | d3.ScaleLogarithmic<number, number> | d3.ScaleSymLog<number, number>
  scaleY: d3.ScaleLinear<number, number> | d3.ScaleSymLog<number, number> | d3.ScaleLogarithmic<number, number>
  data: { label: string, value: number }[]
  width: number
  height: number
  backgroundColor?: string
  connector?: ConnectorStyle
  /** Colors that suit what is under a point, for charts whose ground varies. Undefined where the default ones do. */
  inkAt?: (point: [number, number]) => Ink | undefined
  orientation?: 'horizontal'
  transition?: boolean
  /** Centre of the mark a label names, for charts whose marks are dots on a band (dot plot). */
  markCenter?: (label: string) => { x: number, y: number } | undefined
  /** Moves the texts inside the plot instead of growing the SVG around them, for charts that draw marks out of sight. */
  confined?: boolean
  /** Links a text to its target unless `showLine` is off or the text is on its target, for charts where nothing else tells which mark it is about. */
  linked?: boolean
  /** Where the line to a mark has to end, for charts that write on their marks. Undefined without room for a line. */
  lineEnd?: (target: string, line: [[number, number], [number, number]]) => [number, number] | undefined
  /** Pre-computed snapshots of old annotation positions (captured before DOM is cleared). */
  priorAnnotations?: Map<string, AnnotationSnapshot>
}
