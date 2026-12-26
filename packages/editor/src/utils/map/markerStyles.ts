import IPhCircle from '~icons/ph/circle'
import IPhMapPin from '~icons/ph/map-pin'
import IPhStar from '~icons/ph/star'
import IPhTextT from '~icons/ph/text-t'

export const DEFAULT_MARKER_STYLE = 'dot'

export const MARKER_STYLE_OPTIONS = [
  { value: 'dot', text: 'Dot', description: 'Dot', iconLeft: IPhCircle },
  { value: 'pin', text: 'Pin', description: 'Pin', iconLeft: IPhMapPin },
  { value: 'icon', text: 'Icon', description: 'Icon', iconLeft: IPhStar },
  { value: 'text', text: 'Text', description: 'Text', iconLeft: IPhTextT },
]
