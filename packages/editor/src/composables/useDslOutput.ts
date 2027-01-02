import { useChartConfig } from './useChartConfig'
import { useChartThemeStore } from './useChartTheme'
import { useChartTypeOptions } from './useChartTypeOptions'
import { useDataTransforms } from './useDataTransforms'
import { useScenes } from './useScenes'
import { getChartOptions, DEFAULT_SCENE_DURATION, AnnotationKind, SortDirection, quoteDslString } from '@blueprint-chart/lib'
import type { AnnotationConfig, LayerConfig, OverlayConfig, RangeAnnotationConfig, FreeAnnotationConfig } from '@blueprint-chart/lib'
import { useUnparsedCode } from '@/stores/unparsedCode'
import { useMapLayers } from '@/stores/mapLayers'
import { serializePosition, serializeMaxWidth } from '@/utils/dsl/output'

function repeatLine(a: AnnotationConfig | OverlayConfig, indent: string): string {
  if (a.repeat === 'always') {
    return `${indent}repeat = true\n`
  }
  if (typeof a.repeat === 'number' && a.repeat >= 1) {
    return `${indent}repeat = ${a.repeat}\n`
  }
  return ''
}

function overlayBlock(overlay: OverlayConfig, indent: string): string {
  if (overlay.columns.length === 0) {
    return ''
  }
  const columns = overlay.columns.map(quoteDslString).join(' ')
  const inner = `${indent}  `
  let block = `\n${indent}overlay ${columns} {\n`
  if (overlay.bar) {
    block += `${inner}bar = ${quoteDslString(overlay.bar)}\n`
  }
  if (overlay.title) {
    block += `${inner}title = ${quoteDslString(overlay.title)}\n`
  }
  if (overlay.color) {
    block += `${inner}color = ${quoteDslString(overlay.color)}\n`
  }
  if (overlay.opacity !== undefined) {
    block += `${inner}opacity = ${overlay.opacity}\n`
  }
  if (overlay.pattern) {
    block += `${inner}pattern = ${overlay.pattern}\n`
  }
  if (overlay.muteIfCrosses !== undefined) {
    block += `${inner}muteIfCrosses = ${overlay.muteIfCrosses}\n`
  }
  if (overlay.aboveColor) {
    block += `${inner}aboveColor = ${quoteDslString(overlay.aboveColor)}\n`
  }
  if (overlay.aboveTitle) {
    block += `${inner}aboveTitle = ${quoteDslString(overlay.aboveTitle)}\n`
  }
  if (overlay.belowColor) {
    block += `${inner}belowColor = ${quoteDslString(overlay.belowColor)}\n`
  }
  if (overlay.belowTitle) {
    block += `${inner}belowTitle = ${quoteDslString(overlay.belowTitle)}\n`
  }
  if (overlay.hidden !== undefined) {
    block += `${inner}hidden = ${overlay.hidden}\n`
  }
  block += repeatLine(overlay, inner)
  block += `${indent}}\n`
  return block
}

function layerBlock({ kind, target, props }: LayerConfig, indent: string): string {
  const header = target === undefined ? kind : `${kind} ${quoteDslString(target)}`
  const lines = Object.entries(props).map(([key, value]) => {
    const literal = typeof value === 'string' ? quoteDslString(value) : value
    return `${indent}  ${key} = ${literal}\n`
  })
  return `\n${indent}${header} {\n${lines.join('')}${indent}}\n`
}

export function useDslOutput() {
  const { layers } = useMapLayers()
  const config = useChartConfig()
  const base = config._base
  const chartTheme = storeToRefs(useChartThemeStore()).chartTheme
  const { baseOptions } = useChartTypeOptions()
  const { chartSteps, sceneSteps } = useDataTransforms()
  const { scenes, activeScene } = useScenes()
  const { unparsedCode } = useUnparsedCode()
  const compact = shallowRef(false)

  function generateDsl(): string {
    if (unparsedCode.value !== null) {
      return unparsedCode.value
    }
    let output = `chart ${base.chartType.value} {\n`

    if (base.title.value) {
      output += `  title = ${quoteDslString(base.title.value)}\n`
    }
    if (base.description.value) {
      output += `  description = ${quoteDslString(base.description.value)}\n`
    }
    if (base.altText.value) {
      output += `  altText = ${quoteDslString(base.altText.value)}\n`
    }
    if (base.byline.value) {
      output += `  byline = ${quoteDslString(base.byline.value)}\n`
    }
    if (base.note.value) {
      output += `  note = ${quoteDslString(base.note.value)}\n`
    }
    if (base.source.value) {
      output += `  source = ${quoteDslString(base.source.value)}\n`
    }
    if (base.sourceUrl.value) {
      output += `  sourceUrl = ${quoteDslString(base.sourceUrl.value)}\n`
    }
    if (chartTheme.value && chartTheme.value !== 'blueprint') {
      output += `  theme = "${chartTheme.value}"\n`
    }
    const optionDefs = getChartOptions(base.chartType.value)
    const supportedKeys = optionDefs.map(d => d.key)
    const defaultMap = new Map(optionDefs.filter(d => d.default !== undefined).map(d => [d.key, String(d.default)]))
    const opts = baseOptions.value
    for (const key of supportedKeys) {
      const val = opts[key as keyof typeof opts]
      if (val === undefined) {
        continue
      }
      if (compact.value && defaultMap.has(key) && String(val) === defaultMap.get(key)) {
        continue
      }
      if (key === 'colors' && Array.isArray(val) && val.length > 0) {
        output += `  colors = "${val.join(', ')}"\n`
      }
      else if (typeof val === 'boolean') {
        output += `  ${key} = ${val}\n`
      }
      else if (typeof val === 'string' && val !== '') {
        output += `  ${key} = ${quoteDslString(val)}\n`
      }
    }

    // Layout properties — use toRaw to avoid deep reactive tracking
    const ly = toRaw(base.layout.value)
    if (ly.sizing !== 'max-width') {
      output += `  sizing = "${ly.sizing}"\n`
    }
    if (ly.sizing === 'fixed' && ly.fixedWidth !== 600) {
      output += `  fixedWidth = ${ly.fixedWidth}\n`
    }
    if (ly.sizing === 'max-width' && ly.maxWidth !== 660) {
      output += `  maxWidth = ${serializeMaxWidth(ly.maxWidth)}\n`
    }
    if (ly.heightMode !== 'auto') {
      output += `  heightMode = "${ly.heightMode}"\n`
    }
    if (ly.heightMode === 'fixed' && ly.fixedHeight !== 400) {
      output += `  fixedHeight = ${ly.fixedHeight}\n`
    }
    if (ly.heightMode === 'aspect-ratio' && ly.aspectRatio !== '16:9') {
      output += `  aspectRatio = "${ly.aspectRatio}"\n`
    }
    if (ly.padding !== 16) {
      output += `  padding = ${typeof ly.padding === 'number' ? ly.padding : quoteDslString(ly.padding)}\n`
    }
    if (ly.transparentBackground) {
      output += `  transparentBackground = true\n`
    }
    if (ly.getTheData) {
      output += `  getTheData = true\n`
    }
    if (ly.playerType && ly.playerType !== 'buttons') {
      output += `  player = "${ly.playerType}"\n`
    }
    if (ly.playerPosition !== 'left') {
      output += `  playerPosition = "${ly.playerPosition}"\n`
    }
    if (ly.autoplay) {
      output += `  autoplay = true\n`
    }
    if (ly.sceneDuration !== DEFAULT_SCENE_DURATION) {
      output += `  sceneDuration = ${ly.sceneDuration}\n`
    }
    if (ly.loop) {
      output += `  loop = true\n`
    }

    if (base.sort.value !== SortDirection.None) {
      output += `  sort = ${base.sort.value}\n`
    }

    if (base.data.value) {
      output += '\n  data {\n'
      const lines = base.data.value
        .split('\n')
        .map(l => l.trim())
        .filter(Boolean)
      output += lines.map(l => `    ${l}`).join('\n')
      output += '\n  }\n'
    }

    for (const layer of layers.value) {
      output += layerBlock(layer, '  ')
    }

    for (const h of base.colorizes.value) {
      if (!h.target) {
        continue
      }
      const keyword = h.fromHighlight ? 'highlight' : 'colorize'
      output += `\n  ${keyword} ${quoteDslString(h.target)} {\n`
      if (h.color) {
        output += `    color = "${
          h.color}"\n`
      }
      if (h.label) {
        output += `    label = ${quoteDslString(h.label)}\n`
      }
      output += `  }\n`
    }

    for (const hl of base.highlights.value) {
      if (!hl.target) {
        continue
      }
      output += `\n  highlight ${quoteDslString(hl.target)}\n`
    }

    for (const af of base.areaFills.value) {
      if (!af.from || !af.to) {
        continue
      }
      output += `\n  area-fill ${quoteDslString(af.from)} ${quoteDslString(af.to)} {\n`
      if (af.color) {
        output += `    color = "${
          af.color}"\n`
      }
      if (af.negativeColor) {
        output += `    negativeColor = "${
          af.negativeColor}"\n`
      }
      if (af.opacity !== undefined) {
        output += `    opacity = ${
          af.opacity}\n`
      }
      if (af.interpolation) {
        output += `    interpolation = "${
          af.interpolation}"\n`
      }
      output += `  }\n`
    }

    for (const overlay of base.overlays.value) {
      output += overlayBlock(overlay, '  ')
    }

    for (const a of base.annotations.value) {
      const kind = a.kind ?? AnnotationKind.Point
      if (kind === AnnotationKind.Point) {
        if (!('target' in a) || !a.target) {
          continue
        }
        output += `\n  annotation ${quoteDslString(a.target)} {\n`
        output += repeatLine(a, '    ')
        if (a.text) {
          output += `    text = ${quoteDslString(a.text)}\n`
        }
        if (a.textColor) {
          output += `    textColor = "${
            a.textColor}"\n`
        }
        if (a.maxWidth !== undefined) {
          output += `    maxWidth = ${
            serializeMaxWidth(a.maxWidth)}\n`
        }
        if (a.textOutline !== undefined) {
          output += `    textOutline = ${
            a.textOutline}\n`
        }
        if (a.showLine !== undefined) {
          output += `    showLine = ${
            a.showLine}\n`
        }
        if (a.anchorDirection) {
          output += `    anchorDirection = ${
            a.anchorDirection}\n`
        }
        if (a.textOffsetX !== undefined) {
          output += `    textOffsetX = ${
            a.textOffsetX}\n`
        }
        if (a.textOffsetY !== undefined) {
          output += `    textOffsetY = ${
            a.textOffsetY}\n`
        }
        if (a.lineStyle) {
          output += `    lineStyle = ${
            a.lineStyle}\n`
        }
        if (a.lineWeight !== undefined) {
          output += `    lineWeight = ${
            a.lineWeight}\n`
        }
        if (a.showArrow !== undefined) {
          output += `    showArrow = ${
            a.showArrow}\n`
        }
        if (a.lineTargetDistance !== undefined) {
          output += `    lineTargetDistance = ${
            a.lineTargetDistance}\n`
        }
        if (a.showCircle !== undefined) {
          output += `    showCircle = ${
            a.showCircle}\n`
        }
        if (a.circleSize !== undefined) {
          output += `    circleSize = ${
            a.circleSize}\n`
        }
        if (a.circleStyle) {
          output += `    circleStyle = ${
            a.circleStyle}\n`
        }
        if (a.circleColor) {
          output += `    circleColor = "${
            a.circleColor}"\n`
        }
        output += `  }\n`
      }
      else if (kind === AnnotationKind.Range) {
        const ra = a as RangeAnnotationConfig
        output += `\n  range {\n`
        output += repeatLine(ra, '    ')
        if (ra.start !== undefined) {
          output += `    start = ${typeof ra.start === 'string'
            ? quoteDslString(ra.start)
            : ra.start}\n`
        }
        if (ra.end !== undefined) {
          output += `    end = ${typeof ra.end === 'string'
            ? quoteDslString(ra.end)
            : ra.end}\n`
        }
        if (ra.orientation) {
          output += `    orientation = ${
            ra.orientation}\n`
        }
        if (ra.startAnchor && ra.startAnchor !== 'center') {
          output += `    startAnchor = ${
            ra.startAnchor}\n`
        }
        if (ra.endAnchor && ra.endAnchor !== 'center') {
          output += `    endAnchor = ${
            ra.endAnchor}\n`
        }
        if (ra.bgColor) {
          output += `    bgColor = "${
            ra.bgColor}"\n`
        }
        if (ra.bgOpacity !== undefined) {
          output += `    bgOpacity = ${
            ra.bgOpacity}\n`
        }
        if (ra.direction) {
          output += `    direction = ${
            ra.direction}\n`
        }
        if (ra.text) {
          output += `    text = ${quoteDslString(ra.text)}\n`
        }
        if (ra.textColor) {
          output += `    textColor = "${
            ra.textColor}"\n`
        }
        output += `  }\n`
      }
      else if (kind === AnnotationKind.Free) {
        const fa = a as FreeAnnotationConfig
        output += `\n  note {\n`
        output += repeatLine(fa, '    ')
        if (fa.text) {
          output += `    text = ${quoteDslString(fa.text)}\n`
        }
        if (fa.x !== undefined) {
          output += `    x = ${
            serializePosition(fa.x)}\n`
        }
        if (fa.y !== undefined) {
          output += `    y = ${
            serializePosition(fa.y)}\n`
        }
        if (fa.textColor) {
          output += `    textColor = "${
            fa.textColor}"\n`
        }
        if (fa.maxWidth !== undefined) {
          output += `    maxWidth = ${
            serializeMaxWidth(fa.maxWidth)}\n`
        }
        if (fa.textOutline !== undefined) {
          output += `    textOutline = ${
            fa.textOutline}\n`
        }
        output += `  }\n`
      }
    }

    for (const t of chartSteps.value) {
      output += `\n  transform ${t.type} {\n`
      for (const [k, v] of Object.entries(t.config)) {
        if (v !== undefined && v !== '') {
          output += `    ${k} = ${quoteDslString(v)}\n`
        }
      }
      output += `  }\n`
    }

    for (const s of base.seriesOverrides.value) {
      if (!s.name) {
        continue
      }
      output += `\n  series ${quoteDslString(s.name)} {\n`
      if (s.color) {
        output += `    color = "${
          s.color}"\n`
      }
      if (s.lineWidth !== undefined) {
        output += `    lineWidth = ${
          s.lineWidth}\n`
      }
      if (s.dash) {
        output += `    dash = "${
          s.dash}"\n`
      }
      if (s.interpolation) {
        output += `    interpolation = "${
          s.interpolation}"\n`
      }
      if (s.labelMode) {
        output += `    labelMode = "${
          s.labelMode}"\n`
      }
      if (s.labelText) {
        output += `    labelText = ${quoteDslString(s.labelText)}\n`
      }
      if (s.valueLabels !== undefined) {
        output += `    valueLabels = ${
          s.valueLabels}\n`
      }
      if (s.lineSymbols !== undefined) {
        output += `    lineSymbols = ${
          s.lineSymbols}\n`
      }
      if (s.hidden !== undefined) {
        output += `    hidden = ${
          s.hidden}\n`
      }
      if (s.connectGaps !== undefined) {
        output += `    connectGaps = ${
          s.connectGaps}\n`
      }
      if (s.symbolShape) {
        output += `    symbolShape = "${
          s.symbolShape}"\n`
      }
      if (s.symbolShowOn) {
        output += `    symbolShowOn = "${
          s.symbolShowOn}"\n`
      }
      if (s.symbolStyle) {
        output += `    symbolStyle = "${
          s.symbolStyle}"\n`
      }
      if (s.symbolSize !== undefined) {
        output += `    symbolSize = ${
          s.symbolSize}\n`
      }
      if (s.symbolOpacity !== undefined) {
        output += `    symbolOpacity = ${
          s.symbolOpacity}\n`
      }
      output += `  }\n`
    }

    for (const scene of toRaw(scenes.value)) {
      if (scene.name !== null) {
        output += `\n  scene ${quoteDslString(scene.name)} {\n`
      }
      else {
        output += `\n  scene {\n`
      }
      if (scene.chartType) {
        output += `    type = ${scene.chartType}\n`
      }
      if (scene.properties) {
        for (const [k, v] of Object.entries(scene.properties)) {
          if (typeof v === 'string') {
            output += `    ${k} = ${quoteDslString(v)}\n`
          }
          else {
            output += `    ${k} = ${v}\n`
          }
        }
      }
      if (scene.chartTypeOptions) {
        const sceneChartType = scene.chartType || base.chartType.value
        const sceneOptDefs = getChartOptions(sceneChartType)
        const sceneSupportedKeys = sceneOptDefs.map(d => d.key)
        for (const key of sceneSupportedKeys) {
          const val = scene.chartTypeOptions[key as keyof typeof scene.chartTypeOptions]
          if (val === undefined) {
            continue
          }
          if (key === 'colors' && Array.isArray(val)) {
            output += `    colors = "${val.join(', ')}"\n`
          }
          else if (typeof val === 'boolean') {
            output += `    ${key} = ${val}\n`
          }
          // An empty string overrides what the scene would inherit.
          else if (typeof val === 'string') {
            output += `    ${key} = ${quoteDslString(val)}\n`
          }
        }
      }
      if (scene.data) {
        output += `\n    data {\n`
        const lines = scene.data.split('\n').map(l => l.trim()).filter(Boolean)
        output += lines.map(l => `      ${l}`).join('\n')
        output += `\n    }\n`
      }
      for (const layer of scene.layers ?? []) {
        output += layerBlock(layer, '    ')
      }
      if (scene.colorizes) {
        for (const h of scene.colorizes) {
          if (!h.target) {
            continue
          }
          const keyword = h.fromHighlight ? 'highlight' : 'colorize'
          output += `\n    ${keyword} ${quoteDslString(h.target)} {\n`
          if (h.color) {
            output += `      color = "${h.color}"\n`
          }
          if (h.label) {
            output += `      label = ${quoteDslString(h.label)}\n`
          }
          output += `    }\n`
        }
      }
      if (scene.highlights) {
        for (const hl of scene.highlights) {
          if (!hl.target) {
            continue
          }
          output += `\n    highlight ${quoteDslString(hl.target)}\n`
        }
      }
      if (scene.areaFills) {
        for (const af of scene.areaFills) {
          if (!af.from || !af.to) {
            continue
          }
          output += `\n    area-fill ${quoteDslString(af.from)} ${quoteDslString(af.to)} {\n`
          if (af.color) {
            output += `      color = "${af.color}"\n`
          }
          output += `    }\n`
        }
      }
      if (scene.overlays) {
        for (const overlay of scene.overlays) {
          output += overlayBlock(overlay, '    ')
        }
      }
      if (scene.annotations) {
        for (const a of scene.annotations) {
          const kind = a.kind ?? AnnotationKind.Point
          if (kind === AnnotationKind.Point) {
            if (!('target' in a) || !a.target) {
              continue
            }
            output += `\n    annotation ${quoteDslString(a.target)} {\n`
            output += repeatLine(a, '      ')
            if (a.text) {
              output += `      text = ${quoteDslString(a.text)}\n`
            }
            if (a.textColor) {
              output += `      textColor = "${a.textColor}"\n`
            }
            if (a.maxWidth !== undefined) {
              output += `      maxWidth = ${serializeMaxWidth(a.maxWidth)}\n`
            }
            if (a.textOutline !== undefined) {
              output += `      textOutline = ${a.textOutline}\n`
            }
            if (a.showLine !== undefined) {
              output += `      showLine = ${a.showLine}\n`
            }
            if (a.anchorDirection) {
              output += `      anchorDirection = ${a.anchorDirection}\n`
            }
            if (a.textOffsetX !== undefined) {
              output += `      textOffsetX = ${a.textOffsetX}\n`
            }
            if (a.textOffsetY !== undefined) {
              output += `      textOffsetY = ${a.textOffsetY}\n`
            }
            if (a.lineStyle) {
              output += `      lineStyle = ${a.lineStyle}\n`
            }
            if (a.lineWeight !== undefined) {
              output += `      lineWeight = ${a.lineWeight}\n`
            }
            if (a.showArrow !== undefined) {
              output += `      showArrow = ${a.showArrow}\n`
            }
            if (a.lineTargetDistance !== undefined) {
              output += `      lineTargetDistance = ${a.lineTargetDistance}\n`
            }
            if (a.showCircle !== undefined) {
              output += `      showCircle = ${a.showCircle}\n`
            }
            if (a.circleSize !== undefined) {
              output += `      circleSize = ${a.circleSize}\n`
            }
            if (a.circleStyle) {
              output += `      circleStyle = ${a.circleStyle}\n`
            }
            if (a.circleColor) {
              output += `      circleColor = "${a.circleColor}"\n`
            }
            output += `    }\n`
          }
          else if (kind === AnnotationKind.Range) {
            const ra = a as import('@blueprint-chart/lib').RangeAnnotationConfig
            output += `\n    range {\n`
            output += repeatLine(ra, '      ')
            if (ra.start !== undefined) {
              output += `      start = ${typeof ra.start === 'string' ? quoteDslString(ra.start) : ra.start}\n`
            }
            if (ra.end !== undefined) {
              output += `      end = ${typeof ra.end === 'string' ? quoteDslString(ra.end) : ra.end}\n`
            }
            if (ra.orientation) {
              output += `      orientation = ${ra.orientation}\n`
            }
            if (ra.startAnchor && ra.startAnchor !== 'center') {
              output += `      startAnchor = ${ra.startAnchor}\n`
            }
            if (ra.endAnchor && ra.endAnchor !== 'center') {
              output += `      endAnchor = ${ra.endAnchor}\n`
            }
            if (ra.bgColor) {
              output += `      bgColor = "${ra.bgColor}"\n`
            }
            if (ra.bgOpacity !== undefined) {
              output += `      bgOpacity = ${ra.bgOpacity}\n`
            }
            if (ra.direction) {
              output += `      direction = ${ra.direction}\n`
            }
            if (ra.text) {
              output += `      text = ${quoteDslString(ra.text)}\n`
            }
            if (ra.textColor) {
              output += `      textColor = "${ra.textColor}"\n`
            }
            output += `    }\n`
          }
          else if (kind === AnnotationKind.Free) {
            const fa = a as import('@blueprint-chart/lib').FreeAnnotationConfig
            output += `\n    note {\n`
            output += repeatLine(fa, '      ')
            if (fa.text) {
              output += `      text = ${quoteDslString(fa.text)}\n`
            }
            if (fa.x !== undefined) {
              output += `      x = ${serializePosition(fa.x)}\n`
            }
            if (fa.y !== undefined) {
              output += `      y = ${serializePosition(fa.y)}\n`
            }
            if (fa.textColor) {
              output += `      textColor = "${fa.textColor}"\n`
            }
            if (fa.maxWidth !== undefined) {
              output += `      maxWidth = ${serializeMaxWidth(fa.maxWidth)}\n`
            }
            if (fa.textOutline !== undefined) {
              output += `      textOutline = ${fa.textOutline}\n`
            }
            output += `    }\n`
          }
        }
      }
      if (scene.seriesOverrides) {
        for (const s of scene.seriesOverrides) {
          if (!s.name) {
            continue
          }
          output += `\n    series ${quoteDslString(s.name)} {\n`
          if (s.color) {
            output += `      color = "${s.color}"\n`
          }
          output += `    }\n`
        }
      }
      const isActive = scene.id === activeScene.value?.id
      const ownSteps = isActive && sceneSteps.value ? sceneSteps.value : scene.transforms
      if (ownSteps) {
        for (const t of ownSteps) {
          output += `\n    transform ${t.type} {\n`
          for (const [k, v] of Object.entries(t.config)) {
            if (v !== undefined && v !== '') {
              output += `      ${k} = ${quoteDslString(v)}\n`
            }
          }
          output += `    }\n`
        }
      }
      output += `  }\n`
    }

    output += '}\n'
    return output
  }

  // Initialize synchronously so the first render has the correct value,
  // then keep it updated via watchEffect. flush:'post' prevents recursive
  // updates when multiple components (ExportPanel + ExportEmbedPanel) read
  // the DSL and scene state simultaneously during the same render cycle.
  const dsl = shallowRef('')
  watchEffect(() => {
    dsl.value = generateDsl()
  }, { flush: 'post' })

  return { dsl, compact, generateDsl }
}
