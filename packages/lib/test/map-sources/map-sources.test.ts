// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'

interface Output {
  urls: string[]
  credited: boolean[]
}

// Runs the built package in its own process: vitest aliases the Node backend to
// its source, which hides that the build gives it a second copy of the sources.
describe('configureMapSources in the built package, in Node', () => {
  let output: Output

  beforeAll(() => {
    const script = join(import.meta.dirname, 'render.mjs')
    const stdout = execFileSync(process.execPath, [script], { encoding: 'utf8' })
    output = JSON.parse(stdout)
  }, 60_000)

  it('calls only the configured host', () => {
    const hosts = output.urls.map(url => new URL(url).host)
    expect([...new Set(hosts)]).toEqual(['maps.test'])
  })

  it.each(['/boundaries/FRA-1.topojson', '/tiles.json', '/tiles/', '/relief/'])('asks it for %s', (path) => {
    const paths = output.urls.map(url => new URL(url).pathname)
    expect(paths).toContainEqual(expect.stringContaining(path))
  })

  it('credits the configured tiles in the SVG and the HTML', () => {
    expect(output.credited).toEqual([true, true])
  })
})
