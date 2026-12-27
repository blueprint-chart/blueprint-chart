import type { Ref } from 'vue'
import { getReaderView, setReaderView } from '@blueprint-chart/lib'
import { exportSvg, exportPng, exportFramePng, exportFrameSvg } from '@/utils/export/image'

const NO_CHART_MESSAGE = 'There\'s no chart to export here. Add data, or pick a scene that has a chart.'
const PNG_FAILED_MESSAGE = 'Couldn\'t create the PNG. Try a smaller scale, or download SVG instead.'

export function useImageExport(containerRef: Ref<HTMLElement | null>, cardRef?: Ref<HTMLElement | null>) {
  const error = shallowRef('')

  function getSvgElement(): SVGElement | null {
    return containerRef.value?.querySelector('svg') ?? null
  }

  function getFrameElement(): HTMLElement | null {
    return containerRef.value?.querySelector('.bc-frame') ?? null
  }

  // The card wraps the frame with the export canvas padding and background, so
  // measuring it keeps both downloads matching what the preview shows.
  function getExportRoot(): HTMLElement | null {
    return cardRef?.value ?? getFrameElement()
  }

  function hasChart(): boolean {
    const root = getExportRoot()
    return Boolean(root ? root.querySelector('svg') : getSvgElement())
  }

  /** Both downloads copy the chart before they first wait, so a map can move back right after. */
  function withAuthoredView<T>(copyChart: () => T): T {
    const container = containerRef.value
    const readerView = container && getReaderView(container)
    if (!readerView) {
      return copyChart()
    }
    setReaderView(container, undefined)
    try {
      return copyChart()
    }
    finally {
      setReaderView(container, readerView)
    }
  }

  function downloadSvg() {
    error.value = ''
    if (!hasChart()) {
      error.value = NO_CHART_MESSAGE
      return
    }
    withAuthoredView(copySvg)
  }

  function copySvg() {
    const root = getExportRoot()
    if (root) {
      exportFrameSvg(root)
      return
    }
    const svg = getSvgElement()
    if (svg) {
      exportSvg(svg)
    }
  }

  async function downloadPng(scale = 2) {
    error.value = ''
    if (!hasChart()) {
      error.value = NO_CHART_MESSAGE
      return
    }
    try {
      await withAuthoredView(() => copyPng(scale))
    }
    catch (e) {
      console.error(e)
      error.value = PNG_FAILED_MESSAGE
    }
  }

  function copyPng(scale: number): Promise<void> {
    const root = getExportRoot()
    if (root) {
      return exportFramePng(root, scale)
    }
    const svg = getSvgElement()!
    const { width, height } = svg.getBoundingClientRect()
    return exportPng(svg, width * scale, height * scale)
  }

  return { downloadSvg, downloadPng, error }
}
