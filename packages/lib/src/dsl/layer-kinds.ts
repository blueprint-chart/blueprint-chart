/** Every kind of map layer. The parser, the validation and the editor follow this list. */
export const LAYER_KINDS = ['regions', 'symbols', 'marker', 'area', 'path', 'inset', 'geometry', 'pattern'] as const

export type LayerKind = (typeof LAYER_KINDS)[number]
