import { parseLonLat } from '@blueprint-chart/lib'
import { swapCoordinates } from '@/utils/map/markers'

interface LatLonDraftOptions {
  /** Whether an empty text is refused. */
  isRequired?: boolean
}

/** Edits a saved "longitude,latitude" as a text with the latitude first, saved once it is complete. */
export function useLatLonDraft(saved: () => string, save: (lonLat: string) => void, { isRequired = false }: LatLonDraftOptions = {}) {
  const draft = shallowRef<string>()

  const text = computed(() => draft.value ?? swapCoordinates(saved()))
  const lonLat = computed(() => parseLonLat(swapCoordinates(text.value)))
  const error = computed(() => {
    const isEmptyAllowed = !isRequired && !text.value
    return lonLat.value || isEmptyAllowed ? undefined : 'Enter a latitude and a longitude, such as 48.85, 2.35.'
  })

  function setDraft(value: string) {
    draft.value = value
  }

  function dropDraft() {
    draft.value = undefined
  }

  function saveDraft() {
    if (draft.value !== undefined && !error.value) {
      const next = lonLat.value?.join(',') ?? ''
      save(next)
      dropDraft()
    }
  }

  watch(saved, dropDraft)

  return { text, error, setDraft, dropDraft, saveDraft }
}
