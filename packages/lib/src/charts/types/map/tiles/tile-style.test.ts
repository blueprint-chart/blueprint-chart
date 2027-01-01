import * as d3 from 'd3'
import { describe, expect, it } from 'vitest'
import { wcagContrastRatio } from '../../../contrast'
import { TILE_STYLES, type TileStyle } from './tile-style'

const NAMES = ['light', 'dark', 'minimal', 'terrain'] as const
const COLOR = /^var\(--bc-map-tiles-[a-z-]+, #[0-9a-f]{6}\)$/

/** The fallback is what an exported image is painted with. */
function lightness(color: string): number {
  const [fallback] = color.match(/#[0-9a-f]+/i)!
  return d3.lab(fallback).l
}

function covers({ rules }: TileStyle, layer: string, properties: Record<string, unknown>): boolean {
  return rules.some(rule => rule.layer === layer && (rule.filter?.(properties) ?? true))
}

function labelsOf({ rules }: TileStyle) {
  return rules.map(({ label }) => label).filter(label => label !== undefined)
}

function placeLabel({ rules }: TileStyle, name: string) {
  const rule = rules.find(({ layer, filter }) => layer === 'place' && filter?.({ class: name }))
  return rule!.label!
}

describe('tile styles', () => {
  it.each(NAMES)('%s styles water, main roads, boundaries and places', (name) => {
    const style = TILE_STYLES[name]
    expect(style.name).toBe(name)
    expect(covers(style, 'water', { class: 'river' })).toBe(true)
    expect(covers(style, 'boundary', { admin_level: 2 })).toBe(true)
    expect(covers(style, 'place', { class: 'city' })).toBe(true)
    for (const road of ['motorway', 'trunk', 'primary']) {
      expect(covers(style, 'transportation', { class: road }), road).toBe(true)
    }
  })

  it.each(['light', 'dark', 'terrain'] as const)('%s styles buildings from zoom 13, minor roads and rails', (name) => {
    const style = TILE_STYLES[name]
    const building = style.rules.find(({ layer }) => layer === 'building')
    expect(building?.minzoom).toBe(13)
    expect(covers(style, 'transportation', { class: 'minor' })).toBe(true)
    expect(covers(style, 'transportation', { class: 'rail' })).toBe(true)
  })

  it('dark has a dark background and light a light one; minimal has no building or minor road rule', () => {
    expect(lightness(TILE_STYLES.dark.background)).toBeLessThan(25)
    expect(lightness(TILE_STYLES.light.background)).toBeGreaterThan(90)
    expect(covers(TILE_STYLES.minimal, 'building', {})).toBe(false)
    expect(covers(TILE_STYLES.minimal, 'transportation', { class: 'minor' })).toBe(false)
  })

  it.each(NAMES)('%s takes every color from a CSS variable with a plain fallback', (name) => {
    const { background, labelColor, rules } = TILE_STYLES[name]
    const colors = rules.flatMap(({ fill, stroke }) => [fill, stroke])
    const used = [background, labelColor, ...colors].filter(color => color !== undefined)
    for (const color of used) {
      expect(color).toMatch(COLOR)
    }
  })

  it.each(NAMES)('%s writes the places in a color that stands out', (name) => {
    const style = TILE_STYLES[name]
    const contrast = Math.abs(lightness(style.labelColor) - lightness(style.background))
    expect(labelsOf(style).length).toBeGreaterThan(2)
    expect(contrast).toBeGreaterThan(40)
  })

  it.each(NAMES)('%s tells countries, regions and cities apart', (name) => {
    const style = TILE_STYLES[name]
    const [country, city, region] = ['country', 'city', 'state'].map(kind => placeLabel(style, kind))
    expect(country.isUppercase).toBe(true)
    expect(country.letterSpacing).toBeGreaterThan(0)
    expect(city.fontWeight).toBe(600)
    expect(city.isUppercase).toBeUndefined()
    expect(region.fontWeight).toBeUndefined()
    expect(region.letterSpacing).toBeGreaterThan(0)
    expect(region.letterSpacing).toBeLessThan(country.letterSpacing!)
    expect(region.color).not.toBe(style.labelColor)
  })

  it.each(NAMES)('%s writes the regions in a lighter tone that still reads', (name) => {
    const style = TILE_STYLES[name]
    const { color } = placeLabel(style, 'state')
    const [tone] = color!.match(/#[0-9a-f]+/i)!
    const [usual] = style.labelColor.match(/#[0-9a-f]+/i)!
    const contrast = wcagContrastRatio(tone, style.ground)
    expect(contrast).toBeGreaterThanOrEqual(4.5)
    expect(wcagContrastRatio(usual, style.ground) - contrast).toBeGreaterThan(0.5)
  })

  it.each(NAMES)('%s writes the regions in the label color of a theme that sets no lighter tone', (name) => {
    const { color } = placeLabel(TILE_STYLES[name], 'state')
    expect(color).toMatch(/^var\(--bc-map-tiles-label-muted, var\(--bc-map-tiles-label, #[0-9a-f]{6}\)\)$/)
  })

  it('draws the streets darker than the buildings they run between', () => {
    const { rules } = TILE_STYLES.light
    const building = rules.find(({ layer }) => layer === 'building')!
    const street = rules.find(({ layer, filter }) => layer === 'transportation' && filter?.({ class: 'minor' }))!
    expect(lightness(building.fill!) - lightness(street.stroke!)).toBeGreaterThan(5)
  })

  it('leaves out the rails under the ground', () => {
    expect(covers(TILE_STYLES.light, 'transportation', { class: 'rail', brunnel: 'bridge' })).toBe(true)
    expect(covers(TILE_STYLES.light, 'transportation', { class: 'rail', brunnel: 'tunnel' })).toBe(false)
  })

  it('leaves out the boundaries at sea and the footpaths', () => {
    expect(covers(TILE_STYLES.light, 'boundary', { admin_level: 2, maritime: 1 })).toBe(false)
    expect(covers(TILE_STYLES.light, 'transportation', { class: 'path' })).toBe(false)
  })
})
