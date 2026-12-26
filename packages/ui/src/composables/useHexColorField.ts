import type { Ref } from 'vue'
import { expandHexColor } from '../utils/expandHexColor'
import { isHexColor } from '../utils/isHexColor'

/** With `isClearable`, an emptied field empties the model instead of showing the last color again. */
export function useHexColorField(model: Ref<string>, isClearable = () => false) {
  function onHexInput(event: Event) {
    const value = (event.target as HTMLInputElement).value.trim()
    if (isHexColor(value)) {
      model.value = value
    }
  }

  function onHexChange(event: Event) {
    const input = event.target as HTMLInputElement
    const text = input.value.trim()
    if (text === '' && isClearable()) {
      model.value = ''
      return
    }
    const color = expandHexColor(text)
    if (color) {
      model.value = color
    }
    input.value = color ?? model.value
  }

  return { onHexInput, onHexChange }
}
