export const CHART_CSS = `
/* Blueprint Chart — Runtime Embed Styles
   CSS custom properties with baked-in defaults for standalone iframe usage. */

.bc-frame {
  --bc-frame-font-family: system-ui, -apple-system, sans-serif;
  --bc-frame-padding: 0;
  /* Per-side properties so a multi-value \`padding\` shorthand never lands in a
     single-value shorthand slot, which would invalidate the whole declaration. */
  --bc-frame-padding-top: var(--bc-frame-padding);
  --bc-frame-padding-right: var(--bc-frame-padding);
  --bc-frame-padding-bottom: var(--bc-frame-padding);
  --bc-frame-padding-left: var(--bc-frame-padding);
  --bc-frame-bg: #fff;
  --bc-text-color: #333;
  font-family: var(--bc-frame-font-family);
  background: var(--bc-frame-bg);
  /* currentColor marks (e.g. above-bar value labels) follow the theme text
     colour, not the ambient document colour. */
  color: var(--bc-text-color, #333);
}

/* Keeps the SVG's baked-in background rect (applyCanvasBackground) in sync
   with the frame background; transparentBackground sets the var to
   transparent at runtime. */
.bc-frame .bc-canvas-bg {
  fill: var(--bc-frame-bg, #fff);
}

/* \`theme = "dark"\` emits this class on the frame, so it carries the same
   surface the document-level dark mode does, without depending on an ambient
   data-bs-theme. Keep in sync with DARK_THEME in render/frame-svg.ts. */
.bc-frame.bc-theme-dark {
  --bc-frame-bg: #1c1c1c;
  --bc-text-color: rgba(255, 255, 255, 0.9);
  --bc-axis-color: rgba(255, 255, 255, 0.6);
  --bc-grid-color: #333;

  color: rgba(255, 255, 255, 0.9);
}

.bc-frame-header {
  padding: var(--bc-frame-padding-top) var(--bc-frame-padding-right) var(--bc-frame-header-padding-bottom, 0.5rem) var(--bc-frame-padding-left);
  background: var(--bc-frame-header-bg, transparent);
  border-bottom: var(--bc-frame-header-border-bottom, none);
  margin-bottom: var(--bc-frame-header-margin-bottom, 0);
}

.bc-frame-body {
  padding: 0 var(--bc-frame-padding-right) 0 var(--bc-frame-padding-left);
}

/* Constrained-height mode (\`heightMode\` fixed or aspect-ratio). post-render.ts
   adds .bc-frame--constrained and layout-constraints.ts pins the container
   height with overflow: hidden; without these rules the frame renders at its
   natural height and is guillotined. Mirrors chart.scss — keep the two in
   sync. */
/* An axis label moved inside the plot sits directly on the marks; painting the
   stroke first keeps it readable over a filled band. */
.bc-axis-label-inside {
  paint-order: stroke;
  stroke: var(--bc-frame-bg, #fff);
  stroke-width: 3px;
  stroke-linejoin: round;
}

.bc-frame--constrained {
  flex: 1;
  position: relative;
  min-height: 0;
  overflow: hidden;
}

.bc-frame--constrained .bc-frame-header {
  position: relative;
  z-index: 1;
  background: var(--bc-frame-header-bg, var(--bc-frame-bg, #fff));
}

.bc-frame--constrained .bc-frame-body {
  position: absolute;
  inset: 0;
  z-index: 0;
  overflow: hidden;
}

.bc-frame--constrained .bc-frame-note {
  position: absolute;
  bottom: var(--bc-footer-h, 0);
  left: 0;
  right: 0;
  z-index: 1;
}

.bc-frame--constrained .bc-frame-footer {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  z-index: 1;
}

.bc-frame-title {
  --bc-frame-title-color: var(--bc-text-color, #333);
  --bc-frame-title-font-size: 1.25rem;
  color: var(--bc-frame-title-color);
  font-size: var(--bc-frame-title-font-size);
  font-weight: bold;
  line-height: 1.2;
  margin: 0;
  white-space: pre-line;
}

.bc-frame-description {
  --bc-frame-description-color: var(--bc-text-color, #555);
  --bc-frame-description-font-size: 0.875rem;
  color: var(--bc-frame-description-color);
  font-size: var(--bc-frame-description-font-size);
  margin: 0.25rem 0 0;
  white-space: pre-line;
}

.bc-frame-footer {
  margin-top: 0.5rem;
  gap: 0.25rem 1rem;
  padding: var(--bc-frame-footer-padding-top, 0) var(--bc-frame-padding-right) var(--bc-frame-padding-bottom) var(--bc-frame-padding-left);
  background: var(--bc-frame-footer-bg, transparent);
  border-top: var(--bc-frame-footer-border-top, none);
}

.bc-frame-footer-left {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 0.25rem 0.75rem;
  /* Hides the dot of an item that starts a line: it hangs outside the start
     edge. The 0.25rem left visible keep the focus ring of a link whole. */
  clip-path: inset(-0.25rem -100vw -0.25rem -0.25rem);
}

[dir="rtl"] .bc-frame-footer-left:not([dir="rtl"] [dir="ltr"] *) {
  clip-path: inset(-0.25rem -0.25rem -0.25rem -100vw);
}

.bc-frame-footer-left > :not(:first-child) {
  position: relative;
}

.bc-frame-footer-left > :not(:first-child)::before {
  content: "\\00B7";
  position: absolute;
  inset-inline-start: -0.5rem;
  color: var(--bc-text-color, #888);
}

.bc-frame-footer-right {
  display: flex;
  align-items: center;
}

.bc-frame-note {
  --bc-frame-note-color: var(--bc-text-color, #888);
  --bc-frame-note-font-size: 0.75rem;
  font-style: italic;
  color: var(--bc-frame-note-color);
  font-size: var(--bc-frame-note-font-size);
  margin: 0;
  padding: 0 var(--bc-frame-padding-right) 0 var(--bc-frame-padding-left);
}

.bc-frame-byline,
.bc-frame-source,
.bc-frame-get-the-data {
  --bc-frame-meta-color: var(--bc-text-color, #888);
  --bc-frame-meta-font-size: 0.75rem;
  color: var(--bc-frame-meta-color);
  font-size: var(--bc-frame-meta-font-size);
}

.bc-frame-byline {
  white-space: pre-line;
}

.bc-frame-credit {
  --bc-frame-credit-color: var(--bc-text-color, #666);
  --bc-frame-credit-font-size: 0.75rem;
  color: var(--bc-frame-credit-color);
  font-size: var(--bc-frame-credit-font-size);
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  text-decoration: none;
}

.bc-frame-source-link {
  color: inherit;
  text-decoration: underline;
}

.bc-axis .domain {
  stroke: var(--bc-axis-color, #333);
}

.bc-axis .tick text {
  fill: var(--bc-axis-color, #333);
  font-size: 10px;
}

.bc-axis .tick line {
  stroke: var(--bc-axis-color, #333);
}

.bc-grid-line {
  stroke: var(--bc-grid-color, #e0e0e0);
  stroke-width: 1;
}

.bc-zero-baseline {
  stroke: #666;
  stroke-width: 1;
}

.bc-bar {
  /* fill is set via D3 .attr() from data-bound colors — do not override */
}

.bc-line {
  fill: none;
  stroke-width: 2;
}

.bc-value-label {
  font-size: 11px;
  /* fill is set via D3 .attr() — do not override */
}

.bc-direct-label {
  font-size: 12px;
  font-weight: 600;
}

.bc-tooltip {
  position: absolute;
  pointer-events: none;
  background: var(--bc-tooltip-bg, #fff);
  color: var(--bc-tooltip-color, #212529);
  border: 1px solid var(--bc-tooltip-border-color, #dee2e6);
  border-radius: 4px;
  padding: 6px 10px;
  font-size: 13px;
  box-shadow: 0 2px 8px rgba(0,0,0,0.12);
  max-width: var(--bc-tooltip-max-width, 240px);
  overflow-wrap: break-word;
  z-index: 9999;
  display: none;
}

.bc-crosshair {
  stroke: #999;
  stroke-width: 1;
  pointer-events: none;
}

.bc-arc-label-line {
  fill: none;
  stroke: #999;
  stroke-width: 1;
}

.bc-theme-blueprint-framed {
  --bc-frame-header-border-bottom: 1px solid #e0e0e0;
  --bc-frame-header-padding-bottom: 0.5rem;
  --bc-frame-footer-bg: #f8f8f8;
  --bc-frame-footer-border-top: 1px solid #e0e0e0;
  --bc-frame-footer-padding-top: 0.625rem;
}

[data-bs-theme="dark"] .bc-theme-blueprint-framed:not([data-bs-theme="dark"] [data-bs-theme="light"] *) {
  --bc-frame-header-border-bottom: 1px solid #333;

  --bc-frame-footer-bg: #1c1c1c;
  --bc-frame-footer-border-top: 1px solid #333;
}

[data-bs-theme="dark"] .bc-frame.bc-theme-blueprint-bold:not([data-bs-theme="dark"] [data-bs-theme="light"] *) {
  --bc-frame-bg: #000000;
  --bc-text-color: rgba(255, 255, 255, 0.95);
  --bc-axis-color: rgba(255, 255, 255, 0.7);
  --bc-grid-color: rgba(255, 255, 255, 0.12);
}

.bc-theme-dark .bc-map,
[data-bs-theme="dark"] .bc-map:not([data-bs-theme="dark"] [data-bs-theme="light"] *) {
  --bc-map-land: #3a3a3a;
  --bc-map-border: #1c1c1c;
  --bc-map-no-data: #5a5a5a;
  --bc-map-tile-label: #fff;
  --bc-map-legend-background: #1c1c1c;
  --bc-map-halo: #1c1c1c;
  --bc-map-inset-frame: #6b6b6b;
  --bc-map-symbol-stroke: #fff;
  --bc-map-focus-ring: #8ab4ff;
}

.bc-map--dimmed {
  opacity: 0.25;
}

.bc-map--interactive {
  cursor: grab;
  touch-action: pan-x pan-y;
}

.bc-map:focus-visible {
  outline: 2px solid var(--bc-map-focus-ring, #1a5fb4);
  outline-offset: -2px;
}

.bc-map__plane [tabindex],
.bc-map__overlay [tabindex] {
  outline: none;
}

.bc-map:not(:has(:focus-visible)) .bc-map__focus-ring {
  display: none;
}

.bc-map__controls [role="button"] {
  cursor: pointer;
  outline: none;
}

.bc-map__controls [role="button"]:focus-visible rect {
  stroke: var(--bc-map-focus-ring, #1a5fb4);
  stroke-width: 3;
}

@media (any-pointer: coarse) {
  .bc-map__touch-area {
    display: inline;
  }
}

@media (prefers-reduced-motion: no-preference) {
  .bc-map [data-emphasis-id] {
    transition: opacity 150ms;
  }
}

.blueprint-chart-error {
  color: red;
  padding: 1em;
  border: 1px solid red;
}

body {
  margin: 0;
  overflow: hidden;
}

/* Dark theme: activated by data-bs-theme="dark" on the document (matching the
   editor's convention). The chart owns these colors; the dark frame background
   also drives the renderer's resolveBackgroundColor, so data-mark colors and
   contrast labels adapt at render time. Scoped to .bc-frame so these override
   the frame's own light --bc-frame-bg / --bc-text-color declarations (which are
   set on .bc-frame and would otherwise shadow a document-level override). */
[data-bs-theme="dark"] body {
  /* color themes above-bar value labels (fill: currentColor). */
  background: #1c1c1c;
  color: rgba(255, 255, 255, 0.9);
}

[data-bs-theme="dark"] .bc-frame:not([data-bs-theme="dark"] [data-bs-theme="light"] *) {
  --bc-frame-bg: #1c1c1c;
  --bc-text-color: rgba(255, 255, 255, 0.9);
  --bc-axis-color: rgba(255, 255, 255, 0.6);
  --bc-grid-color: #333;

  color: rgba(255, 255, 255, 0.9);
}
`
