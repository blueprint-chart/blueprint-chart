---
title: Maps
bpcBrandDefault: false
---

# DSL: Maps

Every option and layer key that `chart map` accepts. New to maps? Start with the [map chart page](/charts/map), then come back here to look up a key.

A map is a chart block with **options** (which basemap, which view) and **layers** (what to draw on it):

```bpc
chart map {
  title = "In Mali, fewer than one person in three lives in a city"
  source = "World Bank, 2023"
  crop = "data"
  scaleBar = true

  data {
    series = "Urban share"
    "Mali" = 31.0
    "Niger" = 17.8
    "Burkina Faso" = 27.8
    "Mauritania" = 59.7
    "Senegal" = 54.7
  }

  regions {
    value = "Urban share"
    legendTitle = "Urban population, %"
  }

  marker "Bamako" {
    at = "-7.98,12.61"
  }
}
```

A map needs no `data` block when it only shows markers, areas or tiles.

## Chart options

Beside the [frame and layout keys](/reference/dsl/properties) every chart shares.

### Basemap and view

| Key | Type | Default | Values | Example |
| --- | --- | --- | --- | --- |
| `basemap` | text | `world-countries` | See [Basemaps](#basemaps) | `basemap = "us-states"` |
| `projection` | select | Set by the basemap | `equal-earth`, `natural-earth`, `mercator`, `albers-usa`, `conic-conformal`, `conic-equal-area`, `orthographic` | `projection = "orthographic"` |
| `crop` | select | `basemap` | `basemap` shows it all, `data` zooms to the places in your data | `crop = "data"` |
| `center` | text | (unset) | `"longitude,latitude"` | `center = "2.35,48.85"` |
| `zoom` | number | Fits the view | 0 to 20. The world is about 1, a country 5, a city 11, a street 15 | `zoom = 5` |
| `fit` | text | (unset) | A region name or code. The view frames it, neighbors stay visible | `fit = "France"` |
| `clip` | text | (unset) | A region name or code. Hides the ground outside it | `clip = "Italy"` |
| `tilt` | number | `0` | Degrees, 0 to 60. Leans the ground back | `tilt = 45` |
| `leaveOff` | text | (unset) | Labels of rows to leave off the map, separated by commas | `leaveOff = "World,Atlantis"` |

When several keys frame the map, the order is `fit`, then `crop = "data"`, then `clip`, then the whole basemap. `center` and `zoom` apply on top of that.

Without any of these keys, a world map leaves out Antarctica, and the NUTS basemaps are framed without Svalbard, Madeira and the Azores. Such a place stays on the map when it has its own row, a marker, an annotation or a highlight. Antarctica also comes back once a reader moves an interactive map.

The height of a map follows its shape, up to 400 px, unless `heightMode` sets it. It stays at 400 px with `center`, `zoom`, `tilt`, `tiles` or scenes.

`fit`, `clip` and `crop = "data"` leave out the small parts of a region that are far from the rest of it (500 km or more, and further for a large country), so that the main part fills the map. `fit = "France"` shows mainland France and Corsica, without French Guiana. On `nuts-0`, `fit = "Portugal"` leaves out Madeira and the Azores. Archipelagos such as Indonesia, Japan and New Zealand stay whole. To show a part that is left out, set `center` and `zoom`. With `crop = "data"`, the view also keeps a distant part that is a region with its own row, and the markers placed on a part that is left out.

`albers-usa` and the tile grids have a fixed view: `center` and `zoom` do nothing there.

Use `leaveOff` for rows that are not places, such as a total. They stay in the data, but no layer draws them and the notice about rows that match nothing does not count them. Put quotes around a label that holds a comma: `leaveOff = "World,\"Portland, Oregon\""`.

### Background and controls

| Key | Type | Default | Values | Example |
| --- | --- | --- | --- | --- |
| `tiles` | select | `none` | `none`, `light`, `dark`, `minimal`, `terrain` | `tiles = "light"` |
| `relief` | boolean | `false` | Shades mountains and valleys | `relief = true` |
| `buildings` | boolean | `false` | Draws buildings, raised when the map is tilted | `buildings = true` |
| `scaleBar` | boolean | `false` | Shows a distance in meters or kilometers | `scaleBar = true` |
| `interactive` | boolean | `false` | Lets readers zoom and pan | `interactive = true` |
| `rowNotice` | boolean | `true` | Names the data rows that are not on the map | `rowNotice = false` |

Some of these only work in certain views. The map says so in a short notice, with two exceptions: the scale bar, and tiles on a tile grid, stay hidden without one. Without a `zoom`, the automatic one depends on the width of the map: the same map can show tiles when it is wide and none when it is narrow. Set `zoom` to 3 or more to keep the tiles at any width.

| Option | Needs |
| --- | --- |
| Tiles | A geographic basemap or `none`, a zoom of 3 or more, and any projection but `albers-usa` |
| Relief | The `mercator` projection, and a zoom of 3 or more |
| Buildings | `tiles` set to a style, and a zoom of 14 or more |
| Scale bar | A zoom of 4 or more, and any projection but `albers-usa` |

Tiles keep the style you choose, even when the reader uses dark mode or the chart sets `allowDarkMode = false`. The inset and the markers match the tiles, on the page and in exports. For a dark street map, set `tiles = "dark"`.

### Legend, colors and tooltips

| Key | Type | Default | Values | Example |
| --- | --- | --- | --- | --- |
| `legend` | boolean | `true` | Shows the legends of all layers | `legend = false` |
| `legendPosition` | select | `top` | `top`, `bottom`, `left`, `right`, `top-left`, `top-right`, `bottom-left`, `bottom-right` | `legendPosition = "bottom-left"` |
| `legendAnchor` | select | `start` | `start`, `middle`, `end` | `legendAnchor = "middle"` |
| `colors` | colors | (unset) | CSS colors, separated by commas | `colors = "#2563A0,#C94044"` |
| `colorPalette` | select | `Blueprint` | See [Palettes](/guide/palettes) | `colorPalette = "Egypt"` |
| `autoContrast` | boolean | `false` | Adjusts colors to the background | `autoContrast = true` |
| `allowDarkMode` | boolean | `true` | Follows the dark mode of the reader | `allowDarkMode = false` |
| `tooltips` | boolean | `true` | Shows values on hover and on keyboard focus | `tooltips = false` |

The corner positions (`top-left` and so on) float over the map. The others take room beside it. On a map narrower than 480 px, any position but `top` and `bottom` becomes `top`.

## Basemaps

| Value | What it shows | Match rows by | Default projection |
| --- | --- | --- | --- |
| `world-countries` | 207 countries and territories | Name, ISO 2, ISO 3 | `equal-earth` |
| `continents` | 7 continents | Name | `equal-earth` |
| `us-states` | 50 states and DC | Name, postal code, FIPS | `albers-usa` |
| `us-counties` | 3,142 counties | FIPS, name | `albers-usa` |
| `nuts-0` | 37 European countries | NUTS code, local or English name, ISO 2, ISO 3 | `conic-conformal` |
| `nuts-1` | 123 major European regions | NUTS code, local name | `conic-conformal` |
| `nuts-2` | 328 European regions | NUTS code, local name | `conic-conformal` |
| `us-states-hex` | US states as equal hexagons | Name, postal code, FIPS | Fixed drawing |
| `eu-countries-tiles` | European countries as equal squares | Local or English name, ISO 2, ISO 3 | Fixed drawing |
| `world-countries-tiles` | Countries as equal squares | Name, ISO 2, ISO 3 | Fixed drawing |
| `gb:<ISO3>-ADM<0-2>` | One country, from geoBoundaries. `gb:FRA-ADM1` is the regions of France | Name | `conic-equal-area`, or `mercator` with `tiles` or `relief` |
| `geometry:<name>` | Shapes stored in the chart. See [`geometry`](#geometry) | Name | `mercator` |
| `none` | No regions, for a map of tiles or markers | Nothing | `mercator` |

- The levels of a `gb:` basemap go from the whole country (`ADM0`) to small districts (`ADM2`). Not every country has all three.
- On `world-countries`, a small state with data, such as Singapore or Malta, is drawn as a dot until its shape is large enough to be seen. Dots that would overlap stand side by side, a few pixels from their place.
- European countries match by their local or their English name: `Deutschland`, `Germany` and `DE` all work. The map shows the local one. The regions of `nuts-1` and `nuts-2` only have local names: write `Bayern`, not `Bavaria`.
- The three **tile grids** are drawings, not geography. They leave out tiles, relief, buildings, tilt, markers, paths, insets, and anything placed by coordinates or by city name.

## Layers

A layer is a block inside `chart map`. Three kinds need a quoted name: `marker "Paris"`, `geometry "zone"` and `pattern "Mali"`.

You can repeat `symbols`, `marker`, `area`, `path`, `geometry` and `pattern`. Only the first visible `regions` and the first visible `inset` are drawn.

Every layer accepts `visible`. Set `visible = false` to hide a layer, for example in one scene.

In the tables below, a **column** is a name from the `series` row of your `data` block.

### `regions`

Colors each region by a value. This is a choropleth.

| Key | Type | Default | Values | Example |
| --- | --- | --- | --- | --- |
| `value` | column | First column | The column to color by | `value = "Rate"` |
| `key` | text | `auto` | How rows match regions: `auto`, `name`, `iso2`, `iso3`, `fips`, `nuts` | `key = "fips"` |
| `scale` | text | From the data | `sequential`, `diverging`, `categorical` | `scale = "diverging"` |
| `steps` | text | `quantile` | `quantile`, `quantize` (equal intervals), `natural`, `custom`, `continuous` | `steps = "natural"` |
| `classes` | number | `5` | How many colors, 1 or more, for `quantile`, `quantize` and `natural` | `classes = 4` |
| `breaks` | numbers | (unset) | Limits between colors, with `steps = "custom"` | `breaks = "10,20,50"` |
| `midpoint` | number | `0`, or the middle of the data | Neutral value of a diverging scale | `midpoint = 50` |
| `sharedScale` | boolean | `false` | `true` sets the scale from the data of all scenes, so a value keeps its color | `sharedScale = true` |
| `palette` | text | Chart colors | The name of a [palette](/guide/palettes) | `palette = "Egypt"` |
| `noDataColor` | color | Hatched grey | Any CSS color | `noDataColor = "#eeeeee"` |
| `stroke` | color | White | Color of the borders | `stroke = "#333333"` |
| `strokeWidth` | number | `0.5` | Pixels, 0 or more | `strokeWidth = 1` |
| `labels` | text | `none` | `none`, `name`, `value`, `both` | `labels = "name"` |
| `pattern` | column | (none) | Hatches the regions where this column says yes | `pattern = "Estimate"` |
| `legendTitle` | text | Name of the `value` column | Any text. An empty text removes the title | `legendTitle = "Cases per 100,000"` |
| `numberFormat` | text | `,` | A [d3-format](https://d3js.org/d3-format) pattern | `numberFormat = ".1f"` |
| `visible` | boolean | `true` | `true`, `false` | `visible = false` |

- **Default scale.** Text gives a categorical scale. Numbers on both sides of zero give a diverging one. Other numbers give a sequential one.
- **Limit at the midpoint.** With `quantile`, `quantize` and `natural`, a diverging scale of 2 classes or more always has a limit at its midpoint, so a fall and a rise never share a color. Custom breaks stay as you write them.
- **Rounded limits.** The limits between colors have as many decimals as your data, or fewer when it has very long decimals. Custom breaks and `numberFormat` stay as you write them.
- **Which colors are used.** A sequential scale goes from a pale tint to the *first* color. On a dark ground it goes from a dark tint to that color, or from that color to a pale tint when the color itself is dark. A diverging scale goes from the first color to the second, through a neutral one, which is dark on a dark ground unless one of the two colors is dark too. A categorical scale uses them in order, one per category. The ground is the tiles once they are drawn: it is dark with `tiles = "dark"`. Without them it is the page: it is dark in dark mode.
- **More categories than colors.** The most common categories keep a color. The others share a gray, named "Other" in the legend, and a notice on the map lists them. A single extra category gets the gray under its own name. With `sharedScale`, the categories of all the scenes count, so the notice can list some that the current scene does not show. The default palette has 6 colors. To show more, list your own with `colors`.
- **Labels** go where their region has room for them, regions with data first. When the label of a region with data does not fit, it moves beside its region, linked by a line, except on the tile grids. With more than 60 of these, more than 1,000 regions on the map, or no room beside it, `both` shows the value alone, or else the code. Other labels that do not fit are left out. While a reader drags or zooms the map, only the labels that fit show.
- **Hatched cells.** Empty, `0`, `false` and `no` mean no. Anything else means yes.
- **Names or codes, not both.** With `key = "auto"`, the map picks the one kind that matches the most rows and uses it for all of them. If most rows are names, a row such as `"TCD"` matches nothing.
- **Spelling.** Common variants match (`Ivory Coast`, `Türkiye`, `DRC`), and so does a name with a single typo. Rows that match nothing are named in a notice on the map, which readers see too. `rowNotice = false` hides it.

### `symbols`

Draws a shape on each place, sized by a value.

| Key | Type | Default | Values | Example |
| --- | --- | --- | --- | --- |
| `at` | text | The regions | `lonlat` (coordinates) or `place` (city names). Leave it out to use the regions | `at = "place"` |
| `key` | text | `auto` | How rows match regions: `auto`, `name`, `iso2`, `iso3`, `fips`, `nuts` | `key = "iso3"` |
| `lon` | column | (unset) | Longitudes. Needed with `at = "lonlat"` | `lon = "Longitude"` |
| `lat` | column | (unset) | Latitudes. Needed with `at = "lonlat"` | `lat = "Latitude"` |
| `place` | column | Row labels | City names, with `at = "place"` | `place = "City"` |
| `size` | column | First column | The value to size by. Needed with `at = "lonlat"` | `size = "Population"` |
| `maxSize` | number | `30` | Radius of the largest symbol, in pixels, 0 or more. Lowered on a small map | `maxSize = 20` |
| `color` | column | (none) | The column to color by. Not a color | `color = "Party"` |
| `scale` | text | From the data | `sequential`, `diverging`, `categorical` | `scale = "categorical"` |
| `steps` | text | `quantile` | `quantile`, `quantize`, `natural`, `custom`, `continuous` | `steps = "continuous"` |
| `classes` | number | `5` | How many colors, 1 or more | `classes = 3` |
| `breaks` | numbers | (unset) | Limits between colors, with `steps = "custom"` | `breaks = "0,10"` |
| `palette` | text | Chart colors | The name of a [palette](/guide/palettes) | `palette = "Heep"` |
| `shape` | text | `circle` | `circle`, `square`, `triangle`, `diamond`, `spike`, `arrow` | `shape = "spike"` |
| `angle` | column | (none) | Direction of arrows, in degrees. 0 is up, 90 is right | `angle = "Wind direction"` |
| `opacity` | number | `0.75` | 0 to 1, from invisible to solid | `opacity = 0.5` |
| `cluster` | number | `0` | Merges symbols closer than this many pixels, 0 or more | `cluster = 24` |
| `labels` | text | `none` | `none`, `name` | `labels = "name"` |
| `callouts` | boolean | `false` | Lets a crowded label move away, linked by a line | `callouts = true` |
| `legendTitle` | text | Name of the `size` column | Any text | `legendTitle = "Inhabitants"` |
| `sizeLegend` | boolean | `true` | Shows the size legend | `sizeLegend = false` |
| `sizeLegendValues` | numbers | Three round values | Values to show in the size legend, all above zero | `sizeLegendValues = "1000,5000"` |
| `numberFormat` | text | `,` | A [d3-format](https://d3js.org/d3-format) pattern | `numberFormat = ".2s"` |
| `visible` | boolean | `true` | `true`, `false` | `visible = false` |

- **One color for all.** Set `colors` on the chart. The layer uses the first one.
- **Size is area.** A value twice as large draws twice the area. For a `spike` or an `arrow`, it is the length that grows, with the square root of the value.
- **Not drawn:** values of zero or below, and empty cells.
- **City names.** `Paris` finds the most populated Paris. Write `Paris, US` to pick a country.
- **Clusters** add up the values of the places they merge, and show how many there are.

### `marker`

Points to one place. The name in quotes is also its label.

| Key | Type | Default | Values | Example |
| --- | --- | --- | --- | --- |
| `at` | text | (required) | `"longitude,latitude"` | `at = "2.35,48.85"` |
| `style` | text | `dot` | `dot`, `pin`, `icon`, `text` | `style = "pin"` |
| `icon` | text | `map-pin` | With `style = "icon"`. See [icons](#marker-icons) | `icon = "factory"` |
| `color` | color | First chart color | Any CSS color | `color = "#C94044"` |
| `size` | number | `6` | Radius of a dot, in pixels, 1 or more. Other styles grow alike | `size = 9` |
| `label` | text | The name in quotes | Any text. `\n` starts a new line | `label = "Paris\nHead office"` |
| `labelPosition` | text | Where there is room | `N`, `NE`, `E`, `SE`, `S`, `SW`, `W`, `NW`, `C`. Another side is used when there is no room, or when a dot with `C` is too small for its label or partly covered by another marker | `labelPosition = "W"` |
| `callout` | boolean | When crowded | `true` always links the label with a line, `false` never does | `callout = true` |
| `visible` | boolean | `true` | `true`, `false` | `visible = false` |

#### Marker icons

`map-pin`, `star`, `flag`, `warning`, `fire`, `airplane`, `train`, `car`, `boat`, `house`, `buildings`, `hospital`, `graduation-cap`, `factory`, `lightning`, `drop`, `tree`, `mountains`, `camera`, `info`, `circle`, `square`, `x`, `check`.

### `area`

Fills or outlines one region (`area "Mali" { }`) or a shape of your own (`area { geometry = "zone" }`).

| Key | Type | Default | Values | Example |
| --- | --- | --- | --- | --- |
| `geometry` | text | (unset) | The name of a [`geometry`](#geometry) block | `geometry = "zone"` |
| `fill` | color | `stroke`, or first chart color | Any CSS color | `fill = "#D4A63A"` |
| `opacity` | number | `0.4` | Of the fill, 0 to 1. Use 0 for an outline only | `opacity = 0` |
| `stroke` | color | (none) | Any CSS color | `stroke = "#C94044"` |
| `strokeWidth` | number | `1` | Pixels, 0 or more | `strokeWidth = 2` |
| `label` | text | (none) | Any text | `label = "Flooded zone"` |
| `visible` | boolean | `true` | `true`, `false` | `visible = false` |

### `path`

Draws a line, such as a route, a river or a front line.

| Key | Type | Default | Values | Example |
| --- | --- | --- | --- | --- |
| `geometry` | text | (required) | The name of a [`geometry`](#geometry) block | `geometry = "route"` |
| `stroke` | color | First chart color | Any CSS color | `stroke = "#C94044"` |
| `strokeWidth` | number | `2` | Pixels, 0 or more | `strokeWidth = 3` |
| `dash` | text | `solid` | `solid`, `dashed`, `dotted` | `dash = "dashed"` |
| `label` | text | (none) | Any text, placed halfway along | `label = "Ferry"` |
| `visible` | boolean | `true` | `true`, `false` | `visible = false` |

### `inset`

A small map in a corner. It outlines the place the main map shows. When the legend, a marker or an annotation is already in its corner, it goes to a free one. When no corner is free, it leaves out the markers and annotations it covers.

| Key | Type | Default | Values | Example |
| --- | --- | --- | --- | --- |
| `basemap` | text | `world-countries` | Any [basemap](#basemaps) but a tile grid | `basemap = "continents"` |
| `projection` | text | `equal-earth` | `equal-earth`, `natural-earth`, `mercator`, `albers-usa`, `conic-conformal`, `conic-equal-area`, `orthographic` | `projection = "orthographic"` |
| `position` | text | `bottom-right` | `top-left`, `top-right`, `bottom-left`, `bottom-right` | `position = "top-left"` |
| `size` | number | `25` | Percent of the map width, 1 to 100. Never under 96 px | `size = 30` |
| `fit` | text | (unset) | The region to show in the inset | `fit = "Africa"` |
| `visible` | boolean | `true` | `true`, `false` | `visible = false` |

### `geometry`

Stores shapes inside the chart. It draws nothing by itself. Use it with `basemap = "geometry:name"`, or from an `area` or a `path`.

| Key | Type | Default | Values | Example |
| --- | --- | --- | --- | --- |
| `topojson` | text | (required) | A TopoJSON file as text, with its quotes escaped | `topojson = "{\"type\":\"Topology\"}"` |
| `visible` | boolean | `true` | Has no effect here | `visible = true` |

You rarely write this by hand. Upload a GeoJSON or TopoJSON file in the editor, or call [`importGeometry`](/guide/maps#uploaded-geometry). Coordinates must be longitudes and latitudes.

### `pattern`

Hatches one region (`pattern "Mali" { }`), for example to flag an estimate. For many regions, use the `pattern` key of [`regions`](#regions) instead.

| Key | Type | Default | Values | Example |
| --- | --- | --- | --- | --- |
| `type` | text | `hatch` | `hatch`, `cross`, `dots` | `type = "dots"` |
| `color` | color | Contrasts with the region | Any CSS color | `color = "#333333"` |
| `visible` | boolean | `true` | `true`, `false` | `visible = false` |

## Annotations and highlights

- `annotation "Mali" { text = "..." }` points to a region, by name or code.
- `annotation "2.35,48.85" { text = "..." }` points to coordinates, longitude first.
- `note` works as on any chart. `range` has no axis to follow, so it is not drawn.
- `highlight "Mali"` fades everything else, and outlines the region. It also takes the name of a marker, an area, a path or a symbol.

On a map narrower than 480 px, annotations become numbered dots, with their texts listed below the map. See [Annotations](/reference/dsl/annotations#annotations-on-a-map).

## Scenes

A scene inherits the options and layers of the chart, and of the scenes before it. It only states what changes.

- A layer with the same kind and name **updates** the earlier one. A new name **adds** a layer.
- To remove a layer, set `visible = false`.
- To go back to the automatic view, set `center = ""` and `zoom = ""`.

See [Scenes and transforms](/reference/dsl/scenes-and-transforms#scenes-on-a-map) for an example.

## Validation

`validateChart` reports these problems on maps:

| Code | Level | Meaning |
| --- | --- | --- |
| `unknown-layer-key` | error | The layer has no such key |
| `layer-needs-target` | error | A `marker`, `geometry` or `pattern` has no name |
| `layer-not-supported` | error | A map layer on another chart type |
| `invalid-lonlat` | error | Not a longitude and a latitude |
| `invalid-zoom`, `invalid-tilt`, `invalid-cluster`, `invalid-max-size`, `invalid-inset-size` | error | Not a number, or out of range |
| `invalid-number` | error | Another number of a layer, or one in a list, is not a number or is out of range |
| `invalid-number-format` | error | Not a d3-format pattern |
| `missing-breaks` | error | `steps = "custom"` without `breaks` |
| `invalid-choice` | error | Not one of the listed values, such as the `steps` of regions or the `icon` of a marker |
| `unknown-marker-style` | error | Not one of the four marker styles |
| `unknown-basemap` | error | Not one of the [basemaps](#basemaps) |
| `unknown-column` | error | A layer names a column that is not in the data |
| `missing-column` | error | Symbols with `at = "lonlat"` lack `lon`, `lat` or `size` |
| `color-not-a-column` | error | The `color` of `symbols` is a CSS color. It takes a column: set `colors` on the chart instead |
| `unknown-geometry` | error | A basemap, an `area` or a `path` names a geometry that has no matching block |
| `missing-geometry` | error | A `path` has no `geometry`, or an `area` has neither a region nor a `geometry` |
| `missing-position` | error | A `marker` has no `at` |
| `map-raw-counts` | warning | Regions seem colored by totals. See [Maps handbook](/handbook/maps#normalize-before-you-color) |
| `map-area-distortion` | warning | A choropleth in `mercator` of the world, or of a large or northern country such as Canada. See [Maps handbook](/handbook/maps#pick-a-projection-that-keeps-areas-honest) |

## See also

- [Map chart](/charts/map): one live sample per layer
- [Maps handbook](/handbook/maps): good practice
- [Maps in your site](/guide/maps): files, services and licences
