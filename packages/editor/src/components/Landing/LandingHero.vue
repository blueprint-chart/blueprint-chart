<script setup lang="ts">
import { useChartSession } from '@/stores/chartSession'
import { appVersion, releaseNotesUrl } from '@/config/version'

// Nothing to visit when there are no saved charts, so the ghost CTA only shows
// up once the visitor has one. Read once: the landing page mounts on arrival.
const hasCharts = useChartSession().listSavedCharts().length > 0
</script>

<template>
  <section
    class="landing-hero"
    data-bs-theme="dark"
  >
    <div
      class="landing-hero__grain"
      aria-hidden="true"
    />
    <div class="landing-hero__inner">
      <div class="landing-hero__inner__text">
        <span class="landing-hero__inner__text__eyebrow bc-eyebrow">
          <span
            class="bc-eyebrow__dot"
            aria-hidden="true"
          />
          <a
            :href="releaseNotesUrl"
            class="landing-hero__inner__text__eyebrow__version"
            target="_blank"
            rel="noopener noreferrer"
          >{{ appVersion }}</a>
        </span>
        <h1 class="landing-hero__inner__text__h1">
          The open chart format <em>AI writes.</em>
        </h1>
        <p class="landing-hero__inner__text__sub">
          An open, plain-text chart format an AI can write and any browser can render.
          Self-contained, no backend, no account required. Or build it yourself in the editor.
        </p>
      </div>
      <div class="landing-hero__inner__chart">
        <div class="landing-hero__inner__chart__actions">
          <router-link
            v-if="hasCharts"
            to="/charts"
            class="landing-hero__ghost"
          >
            My charts
          </router-link>
          <router-link
            to="/new"
            class="btn-bc-primary"
          >
            New chart
          </router-link>
        </div>
        <LandingHeroVideo />
      </div>
    </div>
  </section>
</template>

<style scoped lang="scss">
@use "@blueprint-chart/ui/styles/tokens.scss" as tok;

.landing-hero {
  --bc-mark: var(--bc-accent);
  --bc-mark-quiet: color-mix(in srgb, var(--bc-accent) 16%, transparent);
  position: relative;
  overflow: hidden;
  padding: 3rem clamp(1rem, 5vw, 3.75rem) 4.5rem;
  // Lifted off pure black so the video's drop shadow has something to darken.
  background: color-mix(in srgb, tok.$prussian-900 60%, #000);

  &__grain {
    position: absolute;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    background:
      radial-gradient(80% 80% at 12% 8%, rgba(tok.$prussian-300, 0.75), transparent 68%),
      radial-gradient(72% 72% at 90% 94%, rgba(tok.$chartreuse-400, 0.5), transparent 68%);
    filter: url(#bc-stipple-a);
    opacity: 1;
  }

  &__inner {
    position: relative;
    z-index: 1;
    max-width: 74rem;
    margin: 0 auto;
    display: grid;
    gap: 3.25rem;

    &__text {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;

      &__eyebrow {
        margin-bottom: 1rem;

        &__version {
          color: var(--bc-marketing-ink);
          text-transform: none;
          text-underline-offset: 0.2em;
        }
      }

      &__h1 {
        font-size: clamp(2.5rem, 5vw, 4.5rem);
        font-weight: 400;
        line-height: 1.05;
        letter-spacing: -0.02em;
        color: var(--bc-marketing-ink);
        margin-bottom: 0.9rem;
        font-family: "DM Serif Display", Georgia, "Times New Roman", serif;

        :deep(em) {
          font-style: italic;
          color: var(--bc-accent);
        }
      }

      &__sub {
        font-size: 0.95rem;
        color: var(--bc-marketing-ink-dim);
        line-height: 1.65;
        max-width: 38rem;
        margin-bottom: 0;
      }
    }

    &__chart {
      position: relative;
      z-index: 1;
      width: 100%;
      // Shrinks the video on short screens so most of it stays above the fold.
      max-width: min(68rem, max(40rem, calc((100dvh - 22rem) * 16 / 9)));
      margin: 0 auto;

      &::before {
        content: "";
        position: absolute;
        inset: -12% -8% 30%;
        z-index: -1;
        background: radial-gradient(50% 50% at 50% 60%, rgba(0, 0, 0, 0.6), transparent 70%);
        filter: blur(30px);
      }

      &__actions {
        position: absolute;
        top: 0;
        left: 50%;
        z-index: 2;
        transform: translate(-50%, -60%);
        display: flex;
        align-items: center;
        gap: 0.75rem;
        padding: 6px;
        white-space: nowrap;
        border-radius: 14px;
        border: 1px solid var(--bs-border-color-translucent);
        background: color-mix(in srgb, var(--bs-body-bg) 82%, transparent);
        backdrop-filter: blur(12px);
        box-shadow: 0 20px 40px -20px rgba(0, 0, 0, 0.8);
      }
    }
  }

  &__ghost {
    display: inline-flex;
    align-items: center;
    padding: 0.5rem 1.1rem;
    border-radius: var(--bc-radius-md);
    border: 1px solid rgba(tok.$chartreuse-400, 0.5);
    color: var(--bc-marketing-ink);
    font-family: var(--bs-font-monospace, "Geist Mono", ui-monospace, monospace);
    font-size: var(--bs-font-size-sm);
    text-decoration: none;
  }
}

@media (max-width: 51.25rem) {
  .landing-hero {
    padding: 2.5rem 1rem 3rem;

    &__inner__chart {
      max-width: none;
    }
  }
}
</style>
