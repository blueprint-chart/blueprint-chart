import type { LayerConfig } from '../../types'
import { isVisible, type MapConfig } from './config'

interface PlanarConfig {
  config: MapConfig
  /** One message for everything left out. */
  notices: string[]
}

const COORDINATE_PLACEMENTS = ['lonlat', 'place']
const SINGULAR_SUBJECTS = ['relief', 'tilt']
/** British English has no comma before the last "and". */
const SUBJECT_LIST = new Intl.ListFormat('en-GB')

/** What to call a layer that needs coordinates. Undefined for the others. */
function coordinateSubject({ kind, props }: LayerConfig): string | undefined {
  if (kind === 'marker') {
    return 'markers'
  }
  if (kind === 'inset') {
    return 'insets'
  }
  if (kind === 'path') {
    return 'paths'
  }
  if (kind === 'area' && props.geometry) {
    return 'areas with a geometry'
  }
  const isPlacedByCoordinates = COORDINATE_PLACEMENTS.includes(String(props.at))
  return kind === 'symbols' && isPlacedByCoordinates ? 'symbols placed by coordinates' : undefined
}

function describeNeed(subjects: string[]): string {
  const listed = SUBJECT_LIST.format(subjects)
  const sentenceStart = listed.charAt(0).toUpperCase() + listed.slice(1)
  const isSingular = subjects.length === 1 && SINGULAR_SUBJECTS.includes(subjects[0])
  const verb = isSingular ? 'needs' : 'need'
  return `${sentenceStart} ${verb} a geographic basemap`
}

/** A planar basemap has no longitude or latitude, so what needs them is left out. */
export function toPlanarConfig(config: MapConfig): PlanarConfig {
  const shown = config.layers.filter(isVisible)
  const subjects = shown.map(coordinateSubject)
  if (config.relief) {
    subjects.push('relief')
  }
  if (config.buildings) {
    subjects.push('buildings')
  }
  if (config.view.tilt > 0) {
    subjects.push('tilt')
  }
  const uniqueSubjects = new Set(subjects.filter(subject => subject !== undefined))
  const notices = uniqueSubjects.size > 0 ? [describeNeed([...uniqueSubjects])] : []
  const layers = config.layers.filter(layer => !coordinateSubject(layer))
  const view = { ...config.view, tilt: 0 }
  return { config: { ...config, view, layers, tiles: 'none', relief: false, buildings: false }, notices }
}
