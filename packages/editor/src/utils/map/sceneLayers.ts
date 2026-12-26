import type { LayerConfig } from '@blueprint-chart/lib'

function isAlike(a: LayerConfig, b: LayerConfig): boolean {
  return a.kind === b.kind && a.target === b.target
}

/** What a scene changes of each layer it inherits, in their order, then the layers it adds. */
export function splitOverrides(inherited: LayerConfig[], sceneLayers: LayerConfig[]): LayerConfig[] {
  const added = [...sceneLayers]
  const overrides = inherited.map((layer) => {
    const match = added.findIndex(other => isAlike(other, layer))
    const [own] = match === -1 ? [] : added.splice(match, 1)
    return { ...layer, props: own?.props ?? {} }
  })
  return [...overrides, ...added]
}

/**
 * Back to the layers of a scene, without the inherited ones it does not change.
 * An empty one stays before another of the same kind and target, as they are matched in order.
 */
export function joinOverrides(overrides: LayerConfig[], inheritedCount: number): LayerConfig[] {
  const isWritten = ({ props }: LayerConfig, index: number) => index >= inheritedCount || Object.keys(props).length > 0
  return overrides.filter((layer, index) => {
    const isBeforeAlike = overrides.some((other, i) => i > index && isAlike(other, layer) && isWritten(other, i))
    return isWritten(layer, index) || isBeforeAlike
  })
}

/** Sets a prop of a layer for a scene, which only keeps it when it differs from what the scene inherits. */
export function overrideLayer(inherited: LayerConfig[], sceneLayers: LayerConfig[], index: number, key: string, value: string, defaultValue: string): LayerConfig[] {
  const overrides = splitOverrides(inherited, sceneLayers)
  const { [key]: _, ...props } = overrides[index].props
  const inheritedValue = inherited[index]?.props[key] ?? defaultValue
  if (value !== String(inheritedValue)) {
    props[key] = value
  }
  overrides[index] = { ...overrides[index], props }
  return joinOverrides(overrides, inherited.length)
}
