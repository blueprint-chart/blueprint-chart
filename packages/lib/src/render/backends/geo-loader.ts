import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fetchAsset, isAbsoluteUrl } from '../../charts/types/map/asset-store'

/** Walks up to the nearest package.json, so it works from `src/` and from `dist/`. */
function findPackageRoot(directory: string): string {
  const manifest = join(directory, 'package.json')
  if (existsSync(manifest)) {
    return directory
  }
  const parent = dirname(directory)
  if (parent === directory) {
    throw new Error('package root not found')
  }
  return findPackageRoot(parent)
}

/** Reads relative paths from the package's `geo/` directory, so headless renders work offline. */
export async function loadGeoAsset(path: string): Promise<unknown> {
  if (isAbsoluteUrl(path)) {
    return fetchAsset(path)
  }
  const modulePath = fileURLToPath(import.meta.url)
  const packageRoot = findPackageRoot(dirname(modulePath))
  const text = await readFile(join(packageRoot, 'geo', path), 'utf8')
  return JSON.parse(text)
}
