import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const WITHOUT_MAPS = fileURLToPath(new URL('./src/charts/types/map/without-maps.ts', import.meta.url))

// Two script-tag runtimes: `lib.iife.js` for most charts, and `lib.maps.iife.js`
// (`--mode maps`), which the frame of a chart with a map loads instead.
export default defineConfig(({ mode }) => {
  const hasMaps = mode === 'maps'
  const mapCode = { find: /^.*\/types\/map\/(map|a11y)$/, replacement: WITHOUT_MAPS }
  return {
    resolve: { alias: hasMaps ? [] : [mapCode] },
    build: {
      lib: {
        entry: 'src/runtime/index.ts',
        name: 'BlueprintChart',
        fileName: hasMaps ? 'lib.maps' : 'lib',
        formats: ['iife'],
      },
      outDir: 'dist/lib',
      emptyOutDir: !hasMaps,
    },
  }
})
