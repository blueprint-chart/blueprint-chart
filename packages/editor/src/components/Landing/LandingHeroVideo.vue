<script setup lang="ts">
import IPhPause from '~icons/ph/pause'
import IPhPlay from '~icons/ph/play'

const video = useTemplateRef<HTMLVideoElement>('video')
const started = shallowRef(false)
const paused = shallowRef(true)
const videoClass = computed(() => ({ 'landing-hero-video__video--idle': !started.value }))
const toggleLabel = computed(() => (paused.value ? 'Play video' : 'Pause video'))
const toggleIcon = computed(() => (paused.value ? IPhPlay : IPhPause))

function reset() {
  started.value = false
  paused.value = true
}

function play() {
  video.value?.play().catch(reset)
}

function toggle() {
  if (paused.value) {
    play()
    return
  }
  video.value?.pause()
}

function onPlay() {
  started.value = true
  paused.value = false
}

function onPause() {
  paused.value = true
}
</script>

<template>
  <div class="landing-hero-video">
    <div class="landing-hero-video__bar">
      <span
        class="landing-hero-video__bar__dot"
        aria-hidden="true"
      />
      <span
        class="landing-hero-video__bar__dot"
        aria-hidden="true"
      />
      <span
        class="landing-hero-video__bar__dot"
        aria-hidden="true"
      />
      <span
        class="landing-hero-video__bar__name"
        aria-hidden="true"
      >launch.bpc</span>
      <ButtonIcon
        class="landing-hero-video__bar__toggle"
        :icon-left="toggleIcon"
        :label="toggleLabel"
        hide-label
        square
        variant="link"
        size="sm"
        @click="toggle"
      />
    </div>
    <video
      ref="video"
      class="landing-hero-video__video"
      :class="videoClass"
      src="/brag.mp4"
      poster="/brag-poster.jpg"
      aria-label="Blueprint Chart launch video"
      preload="none"
      playsinline
      @click="toggle"
      @play="onPlay"
      @pause="onPause"
      @error="reset"
    />
    <button
      v-if="!started"
      type="button"
      class="landing-hero-video__play"
      @click="play"
    >
      <span class="landing-hero-video__play__icon">
        <IconPhPlay />
      </span>
      <span class="landing-hero-video__play__label">Watch the tour</span>
    </button>
  </div>
</template>

<style scoped lang="scss">
@use "@blueprint-chart/ui/styles/tokens.scss" as tok;

.landing-hero-video {
  position: relative;
  overflow: hidden;
  background: var(--bs-secondary-bg);
  border: 1px solid var(--bs-border-color-translucent);
  border-radius: 14px;
  box-shadow: 0 100px 280px -20px #000;

  &__bar {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 34px;
    padding: 0 14px;
    background: var(--bs-tertiary-bg);
    border-bottom: 1px solid var(--bc-hairline);
    color: var(--bs-secondary-color);
    font: 500 11px/1 var(--bs-font-monospace, "Geist Mono", ui-monospace, monospace);

    &__dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: var(--bc-hairline-strong);
    }

    &__name {
      margin-left: 10px;
      color: var(--bc-marketing-ink);
    }

    &__toggle {
      margin-left: auto;
      color: var(--bc-marketing-ink);

      &:hover {
        color: var(--bs-emphasis-color);
      }

      &:focus-visible {
        outline: 0;
        box-shadow: var(--bc-focus-ring-marketing);
      }
    }
  }

  &__video {
    display: block;
    width: 100%;
    aspect-ratio: 16 / 9;
    background: var(--bs-secondary-bg);
    cursor: pointer;

    &--idle {
      filter: brightness(0.55) saturate(0.9);
    }
  }

  &__play {
    position: absolute;
    left: 50%;
    top: calc(50% + 17px);
    transform: translate(-50%, -50%);
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 10px 22px 10px 10px;
    border-radius: 999px;
    border: 1px solid var(--bs-border-color-translucent);
    background: color-mix(in srgb, var(--bs-body-bg) 60%, transparent);
    backdrop-filter: blur(12px);
    color: var(--bc-marketing-ink);
    font: 500 15px/1 var(--bs-font-monospace, "Geist Mono", ui-monospace, monospace);
    white-space: nowrap;
    cursor: pointer;

    @media (prefers-reduced-motion: no-preference) {
      transition: transform 0.3s cubic-bezier(0.16, 1, 0.3, 1);
    }

    &:active {
      transform: translate(-50%, -50%) scale(0.98);
    }

    &:focus-visible {
      outline: 0;
      box-shadow: var(--bc-focus-ring-marketing);
    }

    &__icon {
      display: grid;
      place-items: center;
      width: 52px;
      height: 52px;
      border-radius: 50%;
      background: tok.$chartreuse-400;
      color: var(--bs-body-bg);
      font-size: 22px;
      box-shadow: 0 0 0 8px rgba(tok.$chartreuse-400, 0.14);
    }
  }
}

@media (max-width: 51.25rem) {
  .landing-hero-video__play {
    gap: 10px;
    padding: 6px 16px 6px 6px;
    font-size: 13px;

    &__icon {
      width: 40px;
      height: 40px;
      font-size: 18px;
    }
  }
}
</style>
