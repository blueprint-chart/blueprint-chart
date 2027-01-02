---
title: Map
bpcBrandDefault: false
---

# Map

> Regions, symbols and markers on a map, to show where something happens.

`map` draws a basemap, then puts layers on top. Color regions by a rate, size circles by a total, or point to a single place. You can combine all three. The [maps reference](/reference/dsl/maps) lists every key.

## When to use

- Place is the story: values are high in the north and low in the south
- Readers will look for where they live
- You need to show where an event happened

## When NOT to use

- You want readers to compare values precisely, or to see a ranking: use [`bar-horizontal`](./bar-horizontal)
- The data is about countries, but the pattern is not geographic: a sorted bar chart is easier to read
- You follow a few places over time: use [`line-multi`](./line-multi)

A quick test: hide the map and read the sorted list. If the list tells the same story, publish the list as a bar chart.

## Your first map

Name the regions, give them values and add a `regions` block:

```bpc
chart map {
  crop = "data"
  data {
    "Mali" = 31.0
    "Niger" = 17.8
    "Chad" = 26.3
    "Mauritania" = 59.7
  }
  regions { legendTitle = "Urban population, %" }
}
```

`crop = "data"` zooms to the countries in your data. Without it, the map shows the whole world but Antarctica. In the editor, check **Zoom to data** in the view settings. Figures: World Bank, 2023.

Rows match regions by name or by code (`MLI`, `ML`). Use the same kind for every row: do not mix `"Mali"` and `"TCD"`. A row that matches nothing is named in a notice on the map, so you can fix its spelling.

## Regions

`regions` colors each region by a value. This kind of map is called a choropleth. Use it for rates and shares, not for totals: see [why](/handbook/maps#normalize-before-you-color).

```bpc
chart map {
  title = "Fewer than one in five people in Niger live in a city"
  description = "Share of the population living in urban areas, 2023"
  source = "World Bank"
  crop = "data"

  data {
    series = "Urban share"
    "Benin" = 51.7
    "Burkina Faso" = 27.8
    "Chad" = 26.3
    "Ghana" = 57.8
    "Guinea" = 37.6
    "Ivory Coast" = 53.4
    "Mali" = 31.0
    "Mauritania" = 59.7
    "Niger" = 17.8
    "Nigeria" = 62.2
    "Senegal" = 54.7
  }

  regions {
    value = "Urban share"
    steps = "custom"
    breaks = "20,30,40,50,60"
    labels = "name"
    legendTitle = "Urban population, %"
  }
}
```

`steps` decides where one color stops and the next one starts. See [how to choose](/handbook/maps#decide-where-colors-change).

When the value is text, each category gets a color. The default palette has 6: with more categories, the least common ones share a gray named "Other". See [how to show more](/reference/dsl/maps#regions).

## Symbols

`symbols` draws a shape on each place, sized by a value. Use it for totals. With `at = "place"`, you only need city names: the map finds their coordinates.

```bpc
chart map {
  title = "Kinshasa and Lagos are the largest of these six cities"
  description = "Inhabitants"
  source = "GeoNames"
  colors = "#2563A0"
  center = "15,12"
  zoom = 2.1
  legendPosition = "left"

  data {
    series = "Population"
    "Kinshasa" = 16000000
    "Lagos" = 15388000
    "Cairo" = 9606916
    "Nairobi" = 4397073
    "Bamako" = 4227569
    "Dakar" = 2646503
  }

  symbols {
    at = "place"
    size = "Population"
    maxSize = 20
    labels = "name"
    numberFormat = ".2s"
  }
}
```

There are three ways to place symbols:

- on regions, by default. Rows are matched as in `regions`
- on cities, with `at = "place"`
- on coordinates, with `at = "lonlat"` and the names of the `lon` and `lat` columns

Add `cluster = 24` when symbols pile up: those closer than 24 pixels merge into one, with a count.

### Other shapes

`spike` leaves more room than circles when places are close together. Here with coordinates:

```bpc
chart map {
  title = "Paris stands far above the other large French cities"
  description = "Inhabitants of each city, without its suburbs"
  source = "GeoNames"
  colors = "#C94044"
  center = "2.6,47.6"
  zoom = 4.7
  legendPosition = "left"

  data {
    series = "Lon","Lat","Population"
    "Paris" = 2.349,48.853,2138551
    "Marseille" = 5.381,43.297,877215
    "Lyon" = 4.848,45.749,520774
    "Toulouse" = 1.444,43.604,511684
    "Nantes" = -1.553,47.217,325070
    "Strasbourg" = 7.746,48.584,274845
    "Bordeaux" = -0.58,44.841,265328
    "Lille" = 3.055,50.634,238695
  }

  symbols {
    at = "lonlat"
    lon = "Lon"
    lat = "Lat"
    size = "Population"
    shape = "spike"
    labels = "name"
  }
}
```

## Markers

`marker` points to one place. Give it a name and its coordinates, longitude first. Web maps often show latitude first, so check the order when you copy them.

```bpc
chart map {
  title = "Three of the largest cities in Mali are in the south"
  center = "-4,16"
  zoom = 4.6

  marker "Bamako" {
    at = "-7.98,12.61"
    style = "pin"
    color = "#C94044"
  }
  marker "Ségou" {
    at = "-6.27,13.43"
  }
  marker "Sikasso" {
    at = "-5.67,11.32"
  }
  area "Mali" {
    fill = "#D4A63A"
  }
}
```

`style = "icon"` draws a symbol such as `airplane`, `factory` or `hospital`. See [all icons](/reference/dsl/maps#marker-icons).

## Areas

`area` fills or outlines one region. The map above uses it to bring Mali forward. An area can also follow a shape of your own, such as a flooded zone. The shape below is an example, not a real zone.

```bpc
chart map {
  title = "An example zone in central France"
  center = "2.6,46.6"
  zoom = 5

  geometry "zone" {
    topojson = "{\"type\":\"Topology\",\"bbox\":[1.6,44.2,3.4,45.9],\"transform\":{\"scale\":[0.000018000180001800016,0.000017000170001699973],\"translate\":[1.6,44.2]},\"objects\":{\"regions\":{\"type\":\"GeometryCollection\",\"geometries\":[{\"type\":\"Polygon\",\"arcs\":[[0]],\"id\":\"region-1\",\"properties\":{\"id\":\"region-1\",\"name\":\"Zone\"}}]}},\"arcs\":[[[0,0],[99999,11765],[-16666,88234],[-72222,-11765],[-11111,-88234]]]}"
  }

  area {
    geometry = "zone"
    fill = "#C94044"
    stroke = "#C94044"
    label = "Example zone"
  }
}
```

## Paths

`path` draws a line, such as a route or a river. This one is simplified to three points.

```bpc
chart map {
  title = "From Paris to Marseille by way of Lyon"
  center = "2.6,46.6"
  zoom = 5

  geometry "route" {
    topojson = "{\"type\":\"Topology\",\"bbox\":[2.35,43.3,5.37,48.86],\"transform\":{\"scale\":[0.00003020030200302003,0.00005560055600556008],\"translate\":[2.35,43.3]},\"objects\":{\"regions\":{\"type\":\"GeometryCollection\",\"geometries\":[{\"type\":\"LineString\",\"arcs\":[0],\"id\":\"region-1\",\"properties\":{\"id\":\"region-1\",\"name\":\"Route\"}}]}},\"arcs\":[[[0,99999],[82118,-55755],[17881,-44244]]]}"
  }

  path {
    geometry = "route"
    stroke = "#2563A0"
    strokeWidth = 3
    dash = "dashed"
  }

  marker "Paris" { at = "2.35,48.86" }
  marker "Lyon" { at = "4.83,45.76" }
  marker "Marseille" { at = "5.37,43.3" }
}
```

## Your own shapes

A `geometry` block stores shapes inside the chart. Areas and paths use it above. It can also be the whole basemap, for example for city districts. In the editor, upload a GeoJSON or TopoJSON file and it writes the block for you.

```bpc
chart map {
  title = "An example with two made-up districts"
  basemap = "geometry:districts"
  legend = false

  geometry "districts" {
    topojson = "{\"type\":\"Topology\",\"bbox\":[0,0,2,2],\"transform\":{\"scale\":[0.00002000020000200002,0.00002000020000200002],\"translate\":[0,0]},\"objects\":{\"regions\":{\"type\":\"GeometryCollection\",\"geometries\":[{\"type\":\"Polygon\",\"arcs\":[[0,1]],\"id\":\"region-1\",\"properties\":{\"id\":\"region-1\",\"name\":\"North district\"}},{\"type\":\"Polygon\",\"arcs\":[[-1,2]],\"id\":\"region-2\",\"properties\":{\"id\":\"region-2\",\"name\":\"South district\"}}]}},\"arcs\":[[[0,50000],[99999,0]],[[99999,50000],[0,49999],[-99999,0],[0,-49999]],[[0,50000],[0,-50000],[99999,0],[0,50000]]]}"
  }

  data {
    "North district" = 12
    "South district" = 34
  }

  regions {
    labels = "both"
  }
}
```

## Patterns

`pattern` hatches a region. Use it for a second fact, such as "this figure is an estimate", and explain it in the `note`. The flag below is made up, to show the effect.

```bpc
chart map {
  title = "An example of a hatched region"
  source = "World Bank, 2023"
  note = "Hatched: example of a figure to read with care"
  crop = "data"

  data {
    "Mali" = 31.0
    "Niger" = 17.8
    "Burkina Faso" = 27.8
    "Chad" = 26.3
  }

  regions {
    legendTitle = "Urban population, %"
  }

  pattern "Chad" {
    type = "hatch"
  }
}
```

## Insets

An inset is a small map in a corner. It tells readers where the main map is.

```bpc
chart map {
  title = "Where Mali is"
  center = "-4,17"
  zoom = 4.2
  scaleBar = true

  area "Mali" {
    fill = "#2563A0"
    label = "Mali"
  }

  inset {
    projection = "orthographic"
    position = "top-right"
    size = 22
  }
}
```

## Street maps

`tiles` draws a detailed background: roads, water, place names. Set `basemap = "none"` when you do not need regions. Add `interactive = true` to let readers zoom and pan.

```bpc
chart map {
  title = "The Eiffel Tower stands by the Seine"
  basemap = "none"
  tiles = "light"
  center = "2.2945,48.8584"
  zoom = 14
  scaleBar = true

  marker "Eiffel Tower" {
    at = "2.2945,48.8584"
    style = "pin"
    color = "#C94044"
  }
}
```

Tiles come from an online service. If it is down, the marker still shows, with a short notice. See [Maps in your site](/guide/maps#remote-services).

## Legends

Each layer adds its own legend: colors for `regions`, sizes for `symbols`, or both. `legendPosition` places them all.

- `top` and `bottom` are the safest, and the only positions kept on phones.
- `bottom-left` and the other corners float over the map. Pick a corner over the sea.

Always set `legendTitle` with the unit: "Urban population, %" and not "Value". When readers hover a legend item, the map fades the regions it does not cover.

## Annotations

Anchor an [annotation](/reference/dsl/annotations#annotations-on-a-map) to a region, or to `"longitude,latitude"`.

```bpc
chart map {
  title = "Niger is the least urban country of the central Sahel"
  source = "World Bank, 2023"
  crop = "data"

  data {
    "Mali" = 31.0
    "Niger" = 17.8
    "Burkina Faso" = 27.8
    "Chad" = 26.3
    "Mauritania" = 59.7
  }

  regions {
    legendTitle = "Urban population, %"
  }

  annotation "Niger" {
    text = "Niger: 18%"
    textOffsetX = 0
    textOffsetY = -30
    showLine = true
  }
}
```

## Scenes

A [scene](/guide/scenes#move-a-map) can change the view, the data and the layers. The camera glides from one view to the next.

```bpc
chart map {
  title = "Fewer than one in three people in the central Sahel live in a city"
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

  scene "Zoom on Bamako" {
    title = "Bamako is the capital of Mali"
    center = "-7.98,12.61"
    zoom = 6

    marker "Bamako" {
      at = "-7.98,12.61"
      style = "pin"
    }
  }
}
```

<!-- options:start -->

## Properties

Every property `map` accepts, beside the [frame and layout keys](/reference/dsl/properties) every chart shares. Anything absent from this table is rejected by `validateChart` and ignored by the renderer.

| Property | Type | Default |
| --- | --- | --- |
| `colors` | colors | (unset) |
| `colorPalette` | select, see [Palettes](/guide/palettes) | `Blueprint` |
| `autoContrast` | boolean | `false` |
| `allowDarkMode` | boolean | `true` |
| `legend` | boolean | `true` |
| `legendPosition` | select: `top`, `bottom`, `left`, `right`, `top-left`, `top-right`, `bottom-left`, `bottom-right` | `top` |
| `legendAnchor` | select: `start`, `middle`, `end` | `start` |
| `tooltips` | boolean | `true` |
| `basemap` | text | `world-countries` |
| `projection` | select: `""`, `equal-earth`, `natural-earth`, `mercator`, `albers-usa`, `conic-conformal`, `conic-equal-area`, `orthographic` | `""` |
| `crop` | select: `basemap`, `data` | `basemap` |
| `center` | text | `""` |
| `zoom` | text | `""` |
| `fit` | text | `""` |
| `clip` | text | `""` |
| `tilt` | text | `0` |
| `leaveOff` | text | `""` |
| `tiles` | select: `none`, `light`, `dark`, `minimal`, `terrain` | `none` |
| `relief` | boolean | `false` |
| `buildings` | boolean | `false` |
| `scaleBar` | boolean | `false` |
| `interactive` | boolean | `false` |
| `rowNotice` | boolean | `true` |

<!-- options:end -->

Layer keys are listed in the [maps reference](/reference/dsl/maps#layers).

## Common pitfalls

- Coloring regions by totals: large populations always win. Use a rate, or symbols
- Writing latitude before longitude: Paris is `"2.35,48.85"`
- Setting `color = "#C94044"` on `symbols`: there, `color` is a column. Use `colors` on the chart
- Hiding missing data. Regions without data are a hatched grey, and the legend says "No data"

## Related types

- [`bar-horizontal`](./bar-horizontal): when the ranking matters more than the place
- [`scatter`](./scatter): when two measures move together

## See also

- [Maps handbook](/handbook/maps)
- [Maps reference](/reference/dsl/maps)
- [Maps in your site](/guide/maps)
