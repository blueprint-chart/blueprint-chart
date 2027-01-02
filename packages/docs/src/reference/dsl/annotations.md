# DSL — Color directives & annotations

Two families of named blocks that target specific data values to draw the eye: **color directives** (`colorize`, `highlight`, `area-fill`, `overlay`) recolor, emphasize or layer reference marks on parts of the chart, and **annotations** (`annotation`, `range`, `note`) attach text and shapes to data points, ranges, or absolute positions. Both share the same "named block with a body" shape, and `highlight` is the verb scenes use to switch emphasis — see [Scenes & transforms](/reference/dsl/scenes-and-transforms).

## Color directives

| Directive | Purpose |
| --- | --- |
| `colorize "<target>" { … }` | Apply a color rule to a target (axis label, value label, etc.). |
| `highlight "<target>" { … }` or `highlight "<target>"` | Emphasize a data point or series. The short form has no body. |
| `area-fill "<from>" "<to>" { … }` | Fill the area between two series with a color (line / area charts). |
| `overlay "<col>" { … }` or `overlay "<from>" "<to>" { … }` | Draw a value mark or a range band on each bar of a bar or column chart. |

### `colorize`

```bpc
chart bar-vertical {
  title = "E is the most frequent letter in English"
  colorPalette = "London"
  sort = descending

  colorize "E" {
    color = "#e15759"
  }

  data {
    "E" = 12.70
    "T" = 9.06
    "A" = 8.17
    "O" = 7.51
  }
}
```

::: info From `packages/lib/src/samples/letter-frequency.bpc`
`colorize` paints a single category (`"E"`) in a contrasting color over the base palette, drawing the eye to the chart's lede.
:::

### `highlight`

The short form `highlight "<name>"` (no body) is the common case — useful inside `scene` blocks for emphasising one series at a time:

```bpc
scene "China spotlight" {
  title = "China alone emits more than the US and India together"

  highlight "China"
}

scene "India rising" {
  title = "India passed the EU to become the third-largest emitter"

  highlight "India"
}

scene "Japan declining" {
  title = "Japan's emissions have fallen since their 2013 peak"

  highlight "Japan"
}
```

::: info From `packages/lib/src/samples/co2-emissions-story.bpc`
Three scenes share the same data and successively highlight one country each — the canonical "guided tour" pattern.
:::

An empty body, `highlight "China" { }`, means the same as the short form. A body with a `color` paints the target in that color, like `colorize`, and does not dim the rest of the chart:

```bpc
highlight "China" {
  color = "#e15759"
}
```

Any other body, such as one with only a `label`, also paints the target, in the default red `#e15759`. Maps do not draw these colors, and say so in a message: use the short form there.

### `area-fill`

```bpc
area-fill "Lower bound" "Upper bound" {
  color = "#94a3b8"
  opacity = 20
}
```

`opacity` is a percentage from 0 to 100 and defaults to `30`, the same scale as `bgOpacity` on a `range` annotation. `opacity = 0.2` is not a 20 % fill, it is a 0.2 % one, and the band is invisible.

::: tip
No bundled sample currently uses `area-fill`. The grammar is documented and parser-tested; the example above is illustrative.
:::

### `overlay`

```bpc
overlay "Low (90% CI)" "High (90% CI)" {
  title = "90% confidence interval"
  pattern = stripes
  color = "#64748b"
}

overlay "2021 to 2022" {
  title = "Change, 2021 to 2022"
  color = "#e15759"
}
```

Overlays sit on the bars of the seven bar and column charts: `bar-vertical`, `bar-horizontal`, `bar-multi`, `bar-grouped`, `bar-split`, `bar-stacked` and `column-stacked`. They read their values from extra columns of the `data` block. Columns that no overlay claims stay bars.

- **Single series** (`bar-vertical`, `bar-horizontal`): the first unclaimed column is the bar, and every overlay sits on it.
- **Multi-series** (`bar-multi`, `bar-grouped`, `bar-split`): each overlay sits on one series, named with `bar`. Without `bar`, or with an unknown name, it goes on the first series. On `bar-split` it draws in that series' panel.
- **Stacked** (`bar-stacked`, `column-stacked`): an overlay spans the whole stack and its values sit on the value axis. Cues compare against the stack total, the sum of the row's visible values. A percent stack (`stackMode = "percent"`) draws no overlay.

The number of columns sets the type: one column draws a value mark (a line across the bar), two columns draw a range band between the two values, whichever is lower or higher.

| Key | Applies to | Meaning |
| --- | --- | --- |
| `title` | both | Name shown in the key and the tooltip. Defaults to the column name (`<from> to <to>` for a range). |
| `color` | both | Any CSS color. Defaults to the text color. |
| `opacity` | both | Percentage from 0 to 100. Defaults to `100` for a value and a whisker, `30` for a band. |
| `pattern` | range only | `solid` (default), `stripes` or `whisker`. |
| `hidden` | both | Keeps the overlay in the DSL but does not draw it. A hidden overlay has no cue. |
| `bar` | both | The series the overlay sits on. Multi-series charts only: on single-series and stacked charts it is ignored and validation warns. A missing or unknown `bar` falls back to the first series, with a warning. |
| `muteIfCrosses` | range only | A number. Fades every bar whose range on that row includes it, ends included. A row with a missing range end never fades. |
| `aboveColor` | value only | Fills bars that reach the mark (equal counts as reaching). |
| `belowColor` | value only | Fills bars below the mark. |
| `aboveTitle` | value only | Key label for `aboveColor`. Defaults to `Above <title>`. |
| `belowTitle` | value only | Key label for `belowColor`. Defaults to `Below <title>`. |
| `repeat` | both | How long the overlay lasts in a scene story, same values as an annotation's `repeat`. See [Scenes & transforms](/reference/dsl/scenes-and-transforms). |

A whisker draws the range as an error bar, suited to a margin of error or a confidence interval.

```bpc
overlay "Harris low" "Harris high" {
  title = "Harris margin of error"
  bar = "Harris"
  pattern = whisker
}
```

Problems such as an unknown column, a non-numeric cell, three or more columns, `pattern` on a value overlay, a cue key on the wrong kind of overlay, an unknown `bar`, no column left for the bars, or a chart type without bars are reported as warnings with an `overlay-` code.

::: info From `packages/lib/src/samples/household-income-change.bpc`
The bars are the 2022 to 2023 change in real median household income. A striped range overlay shows the 90% confidence interval (estimate plus or minus the margin of error) and a value overlay marks the previous year's change.
:::

#### `bar`

```bpc
overlay "Harris low" "Harris high" {
  bar = "Harris"
  title = "Harris margin of error"
  color = "#1f3d5c"
  pattern = stripes
}
```

::: info From `packages/lib/src/samples/election-margin.bpc`
On `bar-multi`, each candidate gets a range overlay on their own bar.
:::

#### `muteIfCrosses`

```bpc
overlay "Low (90% CI)" "High (90% CI)" {
  title = "90% confidence interval"
  pattern = stripes
  color = "#64748b"
  muteIfCrosses = 0
}
```

::: info From `packages/lib/src/samples/household-income-change.bpc`
Bars whose interval includes zero fade to 45% opacity, so the changes that are not statistically clear read as uncertain. Only the bar fades: the overlay and the labels keep their strength. The fade has no key entry, so explain it in `note`.
:::

#### `aboveColor` and `belowColor`

```bpc
overlay "Target" {
  title = "2% guideline"
  aboveColor = "#2a9d8f"
  belowColor = "#e15759"
}
```

::: info From `packages/lib/src/samples/nato-defence-spending.bpc`
Each bar is colored by whether it reaches its row's mark. The key gets "Above 2% guideline" and "Below 2% guideline" entries after the overlay's own. Either key works alone: the other side keeps its normal color. `colorize` wins over these colors, and they win over `negativeColor`. With several value overlays, the first one with a color key colors the bars.
:::

#### `aboveTitle` and `belowTitle`

```bpc
overlay "Target" {
  title = "2% guideline"
  aboveColor = "#2a9d8f"
  aboveTitle = "Meets the guideline"
}
```

Renames the key entry of a cue color. Without its color, a title is ignored.

## Annotations

Three kinds of annotation, sharing a body of properties (`text`, `textOffsetX`, `textOffsetY`, `showArrow`, …):

### Point annotation — anchored to a data key

```bpc
annotation "2021" {
  text = "All-time high cycle"
  textOffsetY = -12
  showArrow = true
}
```

::: info From `packages/lib/src/samples/bitcoin-price.bpc`
A minimal point annotation: the key matches a data label, `textOffsetY` nudges the text up, and an arrow draws back to the point.
:::

A richer point annotation with a connector line and curved leader:

```bpc
annotation "2015" {
  text = "2015 Paris Agreement to limit global warming to 1.5°C "
  maxWidth = 224
  showLine = true
  lineStyle = curve-right
  showArrow = true
  showCircle = true
}
```

::: info From `packages/lib/src/samples/temperature-anomaly.bpc`
Demonstrates `showLine` + `lineStyle = curve-right` for a labelled callout that arcs from the data point to the text block, plus `maxWidth` for wrapping.
:::

### Range and free annotations

```bpc
range {                    // range: spans a domain/value window
  orientation = vertical
  start = "2020"
  end = "2022"
  text = "Pandemic rally"
}

note {                     // free: absolutely positioned
  text = "Methodology footnote"
  x = "10%"
  y = "90%"
}
```

::: tip
The bundled samples do not currently exercise `range` or `note` annotations — these are illustrative. The grammar is parser-tested and the AST node types (`RangeAnnotationNode`, `FreeAnnotationNode`) are exported.
:::

### Annotations on a map

On a [`map`](/charts/map), a point annotation takes a region, by name or code, or `"longitude,latitude"`:

```bpc
chart map {
  title = "Niger is the least urban of these three countries"
  source = "World Bank, 2023"
  crop = "data"

  data {
    "Mali" = 31.0
    "Niger" = 17.8
    "Burkina Faso" = 27.8
  }

  regions {
    legendTitle = "Urban population, %"
  }

  annotation "Niger" {
    text = "Lowest: 18%"
    textOffsetX = 0
    textOffsetY = -30
    showLine = true
  }

  annotation "-7.98,12.61" {
    text = "Bamako"
    textOffsetX = -30
    textOffsetY = 40
    showLine = true
  }
}
```

- A line links the text to its place, unless `textOffsetX` and `textOffsetY` are both `0` or the text is on the symbol of its place. Set `showLine = false` to remove it.
- `note` works as on any chart. `range` is not drawn, because a map has no axis.
- On a tile grid, only regions can be annotated.
- On a map narrower than 480 px, annotations become numbered dots, with their texts listed below. The dot of a small region stands beside it, with a short line that shows even with `showLine = false`. On a tile grid, the dot stays on its tile.
- `highlight` takes a region, or the name of a marker, an area, a path or a symbol.

### Types

The full property surface for each annotation kind is documented in the `AnnotationConfig` / `PointAnnotationConfig` / `RangeAnnotationConfig` / `FreeAnnotationConfig` types exported by `@blueprint-chart/lib`.
