import type { ChartColorize } from '@/stores/chartConfig'
import type { ChartTypeOptions } from '@/stores/chartTypeOptions'
import type { TransformStep } from '@/stores/dataTransforms'
import type { AreaFillConfig, LayerConfig, OverlayConfig, AnnotationConfig, SeriesOverride, HighlightConfig, Playback, PlaybackSettings } from '@blueprint-chart/lib'
import { createPlayback } from '@blueprint-chart/lib'

export interface SceneOverride {
  id: string
  name: string | null
  chartType?: string
  properties?: Record<string, string | number>
  data?: string
  chartTypeOptions?: Partial<ChartTypeOptions>
  colorizes?: ChartColorize[]
  highlights?: HighlightConfig[]
  areaFills?: AreaFillConfig[]
  /** What the scene changes of the map layers it inherits, and the ones it adds. */
  layers?: LayerConfig[]
  overlays?: OverlayConfig[]
  annotations?: AnnotationConfig[]
  seriesOverrides?: SeriesOverride[]
  transforms?: TransformStep[]
}

export interface ScenesSnapshot {
  scenes: SceneOverride[]
  activeIndex: number
}

const CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789'

export function generateSceneId(): string {
  let id = ''
  for (let i = 0; i < 8; i++) {
    id += CHARS[Math.floor(Math.random() * CHARS.length)]
  }
  return id
}

export const useScenesStore = defineStore('scenes', () => {
  const scenes = ref<SceneOverride[]>([])
  const activeIndex = shallowRef(-1)
  const playing = shallowRef(false)
  const autoplayArmed = shallowRef(false)

  let playback: Playback | null = null
  let stopDurationWatch = () => {}

  const activeScene = computed<SceneOverride | null>(() => {
    if (activeIndex.value < 0 || activeIndex.value >= scenes.value.length) {
      return null
    }
    return scenes.value[activeIndex.value]
  })

  function add(): string {
    const id = generateSceneId()
    scenes.value.push({ id, name: null })
    return id
  }

  function remove(index: number) {
    if (index < 0 || index >= scenes.value.length) {
      return
    }
    scenes.value.splice(index, 1)
    if (activeIndex.value >= scenes.value.length) {
      activeIndex.value = scenes.value.length > 0 ? scenes.value.length - 1 : -1
    }
    if (scenes.value.length === 0) {
      activeIndex.value = -1
    }
  }

  function update(index: number, partial: Partial<SceneOverride>) {
    if (index < 0 || index >= scenes.value.length) {
      return
    }
    scenes.value[index] = { ...scenes.value[index], ...partial }
  }

  function setActive(index: number) {
    stopPlayback()
    disarmAutoplay()
    if (index === activeIndex.value) {
      return
    }
    if (index === -1 || (index >= 0 && index < scenes.value.length)) {
      activeIndex.value = index
    }
  }

  // Intent-based navigation reads activeIndex synchronously, so rapid
  // bursts of clicks accumulate correctly (one scene per click).
  function nextScene() {
    setActive(activeIndex.value + 1)
  }

  function previousScene() {
    setActive(activeIndex.value - 1)
  }

  function reorder(from: number, to: number) {
    if (from < 0 || from >= scenes.value.length || to < 0 || to >= scenes.value.length) {
      return
    }
    const [item] = scenes.value.splice(from, 1)
    scenes.value.splice(to, 0, item)
    if (activeIndex.value === from) {
      activeIndex.value = to
    }
    else if (from < activeIndex.value && to >= activeIndex.value) {
      activeIndex.value--
    }
    else if (from > activeIndex.value && to <= activeIndex.value) {
      activeIndex.value++
    }
  }

  function startPlayback(settings: () => PlaybackSettings) {
    if (playing.value) {
      return
    }
    disarmAutoplay()
    playback = createPlayback({
      total: () => scenes.value.length + 1,
      current: () => activeIndex.value + 2,
      go: (step) => {
        activeIndex.value = step - 2
      },
      settings,
      onChange: (value) => {
        playing.value = value
        if (!value) {
          stopDurationWatch()
        }
      },
    })
    stopDurationWatch = watch(() => settings().sceneDuration, () => playback?.refresh())
    playback.play()
  }

  function stopPlayback() {
    playback?.stop()
    playback = null
  }

  function armAutoplay() {
    autoplayArmed.value = true
  }

  function disarmAutoplay() {
    autoplayArmed.value = false
  }

  function reset() {
    stopPlayback()
    disarmAutoplay()
    scenes.value = []
    activeIndex.value = -1
  }

  function snapshot(): ScenesSnapshot {
    return {
      scenes: scenes.value.map(s => ({ ...s })),
      activeIndex: activeIndex.value,
    }
  }

  function hydrate(data: ScenesSnapshot) {
    stopPlayback()
    scenes.value = data.scenes.map(s => ({ ...s }))
    activeIndex.value = data.activeIndex
  }

  return {
    scenes,
    activeIndex,
    playing,
    autoplayArmed,
    activeScene,
    add,
    remove,
    update,
    setActive,
    nextScene,
    previousScene,
    reorder,
    startPlayback,
    stopPlayback,
    armAutoplay,
    disarmAutoplay,
    reset,
    snapshot,
    hydrate,
  }
})

export function useScenes() {
  const store = useScenesStore()
  const { scenes, activeIndex, playing, autoplayArmed, activeScene } = storeToRefs(store)
  return {
    scenes,
    activeIndex,
    playing,
    autoplayArmed: readonly(autoplayArmed),
    activeScene,
    add: store.add,
    remove: store.remove,
    update: store.update,
    setActive: store.setActive,
    nextScene: store.nextScene,
    previousScene: store.previousScene,
    reorder: store.reorder,
    startPlayback: store.startPlayback,
    stopPlayback: store.stopPlayback,
    armAutoplay: store.armAutoplay,
    disarmAutoplay: store.disarmAutoplay,
    reset: store.reset,
    snapshot: store.snapshot,
    hydrate: store.hydrate,
  }
}
