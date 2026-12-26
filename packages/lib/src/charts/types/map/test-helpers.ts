import { vi } from 'vitest'

/** Drives the d3 transitions by hand: d3 reads the time of each frame from `performance`. */
export function controlClock(): (ms: number) => Promise<void> {
  let time = performance.now()
  vi.spyOn(performance, 'now').mockImplementation(() => time)
  const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve))
  return async (ms) => {
    await nextFrame()
    time += ms
    await nextFrame()
    await nextFrame()
  }
}
