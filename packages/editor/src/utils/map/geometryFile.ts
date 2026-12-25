import { GeometryImportError } from '@blueprint-chart/lib'

export const GEOMETRY_FILE_TYPES = '.json,.geojson,.topojson'
export const MAX_FILE_BYTES = 25_000_000
export const TOO_LARGE = 'This file is larger than 25 MB. Simplify it first.'
const UNREADABLE = 'This file could not be read.'

export function geometryFileName(fileName: string): string {
  const name = fileName.replace(/\.[^.]*$/, '').trim()
  return name || 'map'
}

export function geometryErrorMessage(cause: unknown): string {
  return cause instanceof GeometryImportError ? cause.message : UNREADABLE
}
