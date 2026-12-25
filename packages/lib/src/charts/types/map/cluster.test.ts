import * as d3 from 'd3'
import { describe, expect, it } from 'vitest'
import { clusterPoints, type ClusterInput } from './cluster'

describe('clusterPoints', () => {
  const TOLERANCE = 20
  const random = d3.randomLcg(0.42)
  const CROWD = d3.range(300).map((index): ClusterInput => ({
    id: `p${index}`,
    x: random() * 200 - 100,
    y: random() * 200 - 100,
    value: Math.ceil(random() * 5),
  }))

  function distance(a: ClusterInput, b: ClusterInput): number {
    return Math.hypot(a.x - b.x, a.y - b.y)
  }

  it('merges points within the tolerance and sums their values', () => {
    const c = clusterPoints([{ id: 'a', x: 0, y: 0, value: 10 }, { id: 'b', x: 5, y: 0, value: 30 }, { id: 'c', x: 100, y: 0, value: 1 }], 20)
    expect(c).toHaveLength(2)
    expect(c[0]).toMatchObject({ id: 'b', value: 40, members: ['b', 'a'] })
    expect(c[0].x).toBeCloseTo(3.75)
  })

  it.each([0, -5])('tolerance %d keeps every point', (tolerance) => {
    const points = [{ id: 'a', x: 1, y: 2, value: 3 }, { id: 'b', x: 1, y: 2, value: 4 }]
    expect(clusterPoints(points, tolerance)).toEqual([
      { id: 'a', x: 1, y: 2, value: 3, members: ['a'] },
      { id: 'b', x: 1, y: 2, value: 4, members: ['b'] },
    ])
  })

  it('is deterministic and order-independent for the set of members', () => {
    const clusters = clusterPoints(CROWD, TOLERANCE)
    expect(clusterPoints(CROWD, TOLERANCE)).toEqual(clusters)
    expect(clusterPoints([...CROWD].reverse(), TOLERANCE)).toEqual(clusters)
  })

  it('does not chain: a cluster never spans more than 2 * tolerance', () => {
    const line = d3.range(20).map(index => ({ id: `${index}`, x: index * 10, y: 0, value: 1 }))
    for (const points of [CROWD, line]) {
      const pointById = new Map(points.map(point => [point.id, point]))
      const clusters = clusterPoints(points, TOLERANCE)
      expect(clusters.length).toBeGreaterThan(1)
      for (const { members } of clusters) {
        const places = members.map(id => pointById.get(id)!)
        const spans = d3.cross(places, places, distance)
        expect(Math.max(...spans)).toBeLessThanOrEqual(2 * TOLERANCE)
      }
    }
  })

  it('puts every point in one cluster, and leaves no two seeds within the tolerance', () => {
    const clusters = clusterPoints(CROWD, TOLERANCE)
    const members = clusters.flatMap(cluster => cluster.members)
    const allIds = CROWD.map(({ id }) => id)
    expect(d3.sort(members)).toEqual(d3.sort(allIds))
    const seeds = clusters.map(({ id }) => CROWD.find(point => point.id === id)!)
    const gaps = seeds.flatMap((seed, index) => {
      const others = seeds.slice(index + 1)
      return others.map(other => distance(seed, other))
    })
    expect(Math.min(...gaps)).toBeGreaterThan(TOLERANCE)
  })

  it('stays on the first point when no point has a value', () => {
    const [cluster] = clusterPoints([{ id: 'a', x: 1, y: 2, value: 0 }, { id: 'b', x: 3, y: 2, value: 0 }], TOLERANCE)
    expect(cluster).toEqual({ id: 'a', x: 1, y: 2, value: 0, members: ['a', 'b'] })
  })
})
