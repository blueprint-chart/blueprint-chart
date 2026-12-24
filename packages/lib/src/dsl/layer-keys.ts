export const LAYER_KINDS = ['regions', 'symbols', 'marker', 'area', 'path', 'inset', 'geometry', 'pattern'] as const

export type LayerKind = (typeof LAYER_KINDS)[number]

function layerKeys(...keys: string[]): ReadonlySet<string> {
  return new Set([...keys, 'visible'])
}

/** Property keys each layer block accepts. */
export const LAYER_KEYS: Record<LayerKind, ReadonlySet<string>> = {
  regions: layerKeys(
    'key',
    'value',
    'scale',
    'steps',
    'classes',
    'breaks',
    'midpoint',
    'palette',
    'noDataColor',
    'stroke',
    'strokeWidth',
    'labels',
    'pattern',
    'legendTitle',
    'numberFormat',
  ),
  symbols: layerKeys(
    'at',
    'key',
    'lon',
    'lat',
    'place',
    'size',
    'maxSize',
    'color',
    'scale',
    'steps',
    'classes',
    'breaks',
    'palette',
    'shape',
    'angle',
    'opacity',
    'cluster',
    'labels',
    'callouts',
    'legendTitle',
    'sizeLegend',
    'sizeLegendValues',
    'numberFormat',
  ),
  marker: layerKeys('at', 'style', 'icon', 'color', 'size', 'label', 'labelPosition', 'callout'),
  area: layerKeys('geometry', 'fill', 'opacity', 'stroke', 'strokeWidth', 'label'),
  path: layerKeys('geometry', 'stroke', 'strokeWidth', 'dash', 'label'),
  inset: layerKeys('basemap', 'projection', 'position', 'size', 'fit'),
  geometry: layerKeys('topojson'),
  pattern: layerKeys('type', 'color'),
}

/** Layers that mean nothing without a quoted target: `marker "Paris" { ... }`. */
export const LAYERS_NEEDING_TARGET: ReadonlySet<LayerKind> = new Set<LayerKind>(['marker', 'geometry', 'pattern'])
