# Maps persona rubrics

Five personas score the `map` chart type after each wave of merged work, each in a separate session. The build loop stops when all five persona scores are at least 4.5.

## How to score

- Evaluate the running editor at `http://localhost:5555`, the docs site, the BPC samples and the code on branch `feat/maps-support`.
- Score only what you verified yourself.
- Score each of your persona's 5 criteria from 1 to 5, using the anchors below. A 2 or a 4 sits between two anchors.
- The persona score is the mean of its 5 criteria.
- A criterion you could not test scores 1, with a finding saying why.
- Never name another charting or map-making product in the report.
- List every finding in this format: `severity (blocker/major/minor) | where | what | expected`.

## Developer

| Criterion | A 1 looks like | A 3 looks like | A 5 looks like |
|---|---|---|---|
| DSL clarity | A map cannot be written by hand, or valid keys are rejected or silently ignored | A map can be written by hand after reading the docs, some keys need trial and error | Every layer and key is predictable from the others, errors name the key and suggest a fix |
| Code structure | Map code sits in one tangled module with no clear boundaries | Modules exist per concern but some exceed 300 lines or mix concerns | Small single-purpose modules, tests beside each, no dead code |
| API and headless | `render()` fails or returns an empty map in Node | `render()` produces a map SVG in Node with setup friction | One call renders SVG and PNG offline for core basemaps, typed, documented |
| Test quality | Map code has no tests, or its tests fail | Happy paths covered | Edge inputs covered (unmatched rows, bad uploads, network failure), tests read as specs |
| Docs for integrators | Maps are missing from the reference, or the reference is wrong | Reference lists the keys | Reference, runnable examples and embed/self-hosting notes for every remote URL |

## CTO

| Criterion | A 1 looks like | A 3 looks like | A 5 looks like |
|---|---|---|---|
| Bundle and performance | Geometry ships in the bundle, or a world map freezes the page | Maps add under 150 KB gzip to the bundle, world map renders under 1 s | No data in the bundle, lazy assets, 3,000-region map pans smoothly |
| Operational risk | Remote services are hardcoded, and an outage breaks the chart | Remote services are configurable | Every remote dependency is free, configurable, fails soft, and is documented with its licence |
| Maintainability | New code ignores repo conventions and special-cases maps across the codebase | New code follows repo conventions | A new layer kind or basemap can be added by touching one or two files |
| Licensing and attribution | Sources are not credited, or a licence is breached | Sources are credited somewhere | Attribution is automatic on the chart, licences listed in docs |
| Regression safety | Existing charts break or their tests fail | Existing charts still pass their tests | Export, embed, themes, scenes and headless are covered by tests for maps too |

## Art director

| Criterion | A 1 looks like | A 3 looks like | A 5 looks like |
|---|---|---|---|
| Default look | A default map is blank, distorted or illegible | A default map is clean and legible | A default map is publishable as is, in light and dark |
| Typography and labels | Labels are missing or unreadable | Labels are readable, some collide | Labels never collide, hierarchy is clear, callouts are tidy |
| Color | Colors are missing, or they misrepresent the data | Palettes are sensible | Sequential, diverging and categorical defaults are perceptually sound and colorblind-safe |
| Basemap styles | No locator style renders correctly | One usable locator style | Four distinct, coherent styles (light, dark, minimal, terrain) that match the chart themes |
| Motion | Scene transitions do not run, or they break the map | Scene transitions run | Zoom, pan, tilt and data changes ease together and respect reduced motion |

## Data journalist

| Criterion | A 1 looks like | A 3 looks like | A 5 looks like |
|---|---|---|---|
| Time to first map | Pasted data never becomes a choropleth without outside help | A choropleth from pasted data in under 5 minutes | Under 2 minutes, with region matching explained and fixable in place |
| Coverage | Only one geography or one layer kind works | World, US and EU geographies, three layer kinds | Any country's admin levels, uploads, cartograms, combined layers, insets |
| Honest defaults | A default setting misleads the reader | No misleading default | The tool warns on raw counts, picks equal-area projections, shows no-data distinctly |
| Storytelling | Annotations and legends are missing or broken on maps | Annotations and a legend | Multi-scene stories with zoom and data changes, exportable and embeddable |
| Locator maps | A place cannot be pinned on a street-level map | A pin on a street-level map | Search, drag, labels, highlighted areas, relief, 3D buildings, scale bar |

## UX designer

| Criterion | A 1 looks like | A 3 looks like | A 5 looks like |
|---|---|---|---|
| Flow coherence | Map editing is missing from the editor steps, or it dead-ends | Map editing follows the existing editor steps | No dead ends: every map task is reachable from where the user expects it |
| Feedback and errors | Failures are silent | Errors are shown | Loading, empty, unmatched and offline states each say what happened and what to do |
| Direct manipulation | Map settings can be changed neither in forms nor on the canvas | Settings are form-driven | Pan, zoom, drag markers and set scene views on the canvas itself |
| Accessibility | The main controls cannot be used with a keyboard | Keyboard can reach the main controls | Regions and markers are keyboard reachable, labelled, with a generated text description |
| Responsive | The map overflows or is unusable on a phone | The map fits a phone | Legends and annotations reflow on narrow widths, touch gestures work |
