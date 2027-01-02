import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import dts from 'vite-plugin-dts'
import { findUntypedDependencies } from './scripts/dts-dependencies'
import { addDtsExtensions } from './scripts/dts-extensions'

const srcDir = fileURLToPath(new URL('./src', import.meta.url))
const distDir = fileURLToPath(new URL('./dist', import.meta.url))
const packageDir = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  plugins: [
    dts({
      entryRoot: 'src',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/test-setup.ts'],
      insertTypesEntry: true,
      rollupTypes: false,
      beforeWriteFile: (filePath, content) => {
        const relativeDir = relative(distDir, dirname(filePath))
        const sourceDir = join(srcDir, relativeDir)
        return { content: addDtsExtensions(content, sourceDir) }
      },
      afterBuild: (emittedFiles) => {
        const problems = findUntypedDependencies(emittedFiles.values(), packageDir)
        if (problems.length > 0) {
          throw new Error(problems.join('\n'))
        }
      },
    }),
  ],
  build: {
    lib: {
      // `index` is the full public API. `embed` is a narrow entry exposing only
      // the srcdoc builder + message contract (so hosts building an embed iframe
      // don't pull the chart engine). `runtime` is the ESM form of the embed
      // runtime (initBlueprint / scene controllers) for module-form consumers.
      entry: {
        index: 'src/index.ts',
        embed: 'src/embed.ts',
        runtime: 'src/runtime/index.ts',
      },
      formats: ['es'],
      fileName: (_format, entryName) => `${entryName}.js`,
    },
    rollupOptions: {
      external: [
        'd3', 'd3-blueprint', 'd3-transition', 'chroma-js', 'dayjs', '@floating-ui/dom', 'topojson-client', 'topojson-server', 'topojson-simplify', 'pbf', '@mapbox/vector-tile',
        '@blueprint-chart/lib/internal/node-backend',
        'jsdom', '@napi-rs/canvas', '@resvg/resvg-js',
      ],
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    passWithNoTests: true,
    // Drawing a map takes seconds on a busy machine.
    testTimeout: 60_000,
    setupFiles: ['src/test-setup.ts'],
    // Vitest blanks CSS files, `?raw` imports included; PLAYER_CSS needs the real text.
    css: { include: [/player\.css/] },
    // The unified render() front door reaches the Node backend via the
    // conditional subpath export `@blueprint-chart/lib/internal/node-backend`,
    // which resolves to `dist/node-backend/` only after a build. Under vitest we
    // run against source, so alias the subpath to the backend's source module —
    // otherwise tests would depend on a prior `pnpm build` to resolve the import.
    alias: {
      '@blueprint-chart/lib/internal/node-backend': new URL('./src/render/backends/node-backend.ts', import.meta.url).pathname,
    },
  },
})
