import { nearest } from './suggest'

export const BLOCKS = [
  'data', 'regions', 'symbols', 'marker', 'area', 'path', 'inset', 'geometry', 'pattern',
  'colorize', 'highlight', 'area-fill', 'overlay', 'annotation', 'range', 'note', 'series', 'scene', 'transform',
]

/** Names of a block that are too far from its keyword to be found by edit distance. */
const SYNONYMS = new Map([['choropleth', 'regions']])

export function isUnknownBlock(name: string): boolean {
  return !BLOCKS.includes(name)
}

export function describeUnknownBlock(name: string): string {
  const suggestion = SYNONYMS.get(name.toLowerCase()) ?? nearest(name, BLOCKS)
  const hint = suggestion ? ` Did you mean \`${suggestion}\`?` : ''
  return `Unknown block \`${name}\`.${hint}`
}
