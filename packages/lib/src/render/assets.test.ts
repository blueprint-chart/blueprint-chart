import { beforeEach, describe, expect, it } from 'vitest'
import { needAsset, settleAssets } from './assets'

describe('needed assets', () => {
  let container: HTMLElement

  beforeEach(() => {
    container = document.createElement('div')
  })

  it('resolves false when nothing is pending', async () => {
    expect(await settleAssets(container)).toBe(false)
  })

  it('resolves true once every needed promise has settled, rejections included', async () => {
    const settled: string[] = []
    const slow = new Promise(resolve => setTimeout(resolve, 5)).then(() => settled.push('slow'))
    needAsset(container, slow)
    needAsset(container, Promise.reject(new Error('404')))
    expect(await settleAssets(container)).toBe(true)
    expect(settled).toEqual(['slow'])
    expect(await settleAssets(container)).toBe(false)
  })

  it('answers true to every caller waiting on the same promises', async () => {
    needAsset(container, Promise.resolve())
    const answers = await Promise.all([settleAssets(container), settleAssets(container)])
    expect(answers).toEqual([true, true])
  })

  it('keeps a promise needed while waiting for the next call', async () => {
    needAsset(container, Promise.resolve())
    const first = settleAssets(container)
    needAsset(container, Promise.resolve())
    expect(await first).toBe(true)
    expect(await settleAssets(container)).toBe(true)
  })

  it('tracks containers separately', async () => {
    needAsset(container, Promise.resolve())
    expect(await settleAssets(document.createElement('div'))).toBe(false)
  })
})
