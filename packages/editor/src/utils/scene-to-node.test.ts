import { describe, it, expect } from 'vitest'
import { convertLayers, DslNodeType, type LayerConfig } from '@blueprint-chart/lib'
import { sceneOverrideToSceneNode } from './scene-to-node'

describe('sceneOverrideToSceneNode', () => {
  it('returns a minimal SceneNode for an empty override', () => {
    const node = sceneOverrideToSceneNode({ id: 's1', name: null })
    expect(node.type).toBe(DslNodeType.Scene)
    expect(node.properties).toEqual([])
    expect(node.colorizes).toEqual([])
  })

  it('encodes chartType override as a `type` property', () => {
    const node = sceneOverrideToSceneNode({ id: 's1', name: null, chartType: 'line' })
    const typeProp = node.properties.find(p => p.key === 'type')
    expect(typeProp?.value).toBe('line')
  })

  it('does not emit annotationVisibility on the scene node', () => {
    const node = sceneOverrideToSceneNode({ id: 's', name: 'S', annotations: [] })
    expect('annotationVisibility' in node).toBe(false)
  })

  it('carries scene overlays onto the node', () => {
    const overlays = [{ columns: ['A', 'B'], title: 'Band', opacity: 30 }]
    const node = sceneOverrideToSceneNode({ id: 's1', name: null, overlays })
    expect(node.overlays).toEqual(overlays)
  })

  it('carries scene layers onto the node', () => {
    const layers: LayerConfig[] = [
      { kind: 'regions', props: { value: 'Total' } },
      { kind: 'marker', target: 'Paris', props: { size: 4 } },
    ]
    const node = sceneOverrideToSceneNode({ id: 's1', name: null, layers })
    expect(convertLayers(node.layers)).toEqual(layers)
    expect(node.layers.map(({ type, target }) => [type, target])).toEqual([[DslNodeType.Layer, null], [DslNodeType.Layer, 'Paris']])
  })
})
