<script setup lang="ts">
const video = useTemplateRef<HTMLVideoElement>('video')
const started = shallowRef(false)
const paused = shallowRef(true)
const videoClass = computed(() => ({ 'landing-hero-video__video--idle': !started.value }))
const toggleLabel = computed(() => (paused.value ? 'Play video' : 'Pause video'))

function play() {
  video.value?.play()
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
      <button
        type="button"
        class="landing-hero-video__bar__toggle"
        :aria-label="toggleLabel"
        @click="toggle"
      >
        <IconPhPlay v-if="paused" />
        <IconPhPause v-else />
      </button>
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
  background: #0e1218;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 14px;
  box-shadow: 0 100px 280px -20px #000;

  &__bar {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 34px;
    padding: 0 14px;
    background: #12171f;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    color: #8a96a6;
    font: 500 11px/1 var(--bs-font-monospace, "Geist Mono", ui-monospace, monospace);

    &__dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: #2a313c;
    }

    &__name {
      margin-left: 10px;
      color: #c9d2dd;
    }

    &__toggle {
      display: grid;
      place-items: center;
      width: 26px;
      height: 26px;
      margin-left: auto;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: transparent;
      color: #c9d2dd;
      font-size: 15px;
      cursor: pointer;

      &:hover {
        background: rgba(255, 255, 255, 0.08);
        color: #fff;
      }
    }
  }

  &__video {
    display: block;
    width: 100%;
    aspect-ratio: 16 / 9;
    background: #0e1218;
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
    border: 1px solid rgba(255, 255, 255, 0.16);
    background: rgba(14, 18, 24, 0.6);
    backdrop-filter: blur(12px);
    color: #eef2f6;
    font: 500 15px/1 var(--bs-font-monospace, "Geist Mono", ui-monospace, monospace);
    white-space: nowrap;
    cursor: pointer;

    @media (prefers-reduced-motion: no-preference) {
      transition: transform 0.3s cubic-bezier(0.16, 1, 0.3, 1);
    }

    &:active {
      transform: translate(-50%, -50%) scale(0.98);
    }

    &__icon {
      display: grid;
      place-items: center;
      width: 52px;
      height: 52px;
      border-radius: 50%;
      background: tok.$chartreuse-400;
      color: #0e1218;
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
