---
title: Maps
bpcBrandDefault: false
---

# Maps

> A map is the right chart when place explains the numbers. This page covers what to map, how to color it, and how to keep it honest.

## Ask if you need a map

A map answers "where?". It is poor at "how much?" and "which is first?". If your finding is "Norway leads", draw a [sorted bar chart](/charts/bar-horizontal). If it is "the north lags behind the south", draw a map.

## Normalize before you color

A **choropleth** colors whole regions. Never color regions by a raw count. More people live in India than in Iceland, so India has more of nearly everything: more cars, more crimes, more hospitals. A map of totals is a map of population.

Divide first:

| Instead of | Map |
| --- | --- |
| Number of cases | Cases per 100,000 people |
| Number of doctors | Doctors per 1,000 people |
| Farms | Farms per square kilometer |
| Votes for a party | Share of the vote |

If the total itself is the story, use [symbols](/charts/map#symbols). A circle over a country does not claim that the whole territory shares the value.

`validateChart` warns you with `map-raw-counts` when a column looks like totals. In the editor, one click on this warning turns the regions into symbols.

## Beware of large, empty places

Readers see surface first. Russia fills a map of Europe and Asia, while Singapore is invisible. On an election map, a rural district with few voters can cover more paper than a whole city.

Three ways out:

- **Symbols**, sized by the number of people concerned.
- **A tile grid**, where each region is a square or a hexagon of the same size. Small countries become readable. Shapes and distances are lost, so each tile carries its code. On a phone, the codes of a world grid are too small to read.
- **An inset**, to enlarge a small but important area.

```bpc
chart map {
  title = "Every country gets the same space on a tile grid"
  description = "Share of the population living in urban areas, 2023. Grey: not in this selection"
  source = "World Bank"
  basemap = "world-countries-tiles"

  data {
    series = "Urban share"
    "Algeria" = 74.7
    "Argentina" = 92.2
    "Australia" = 87.5
    "Brazil" = 87.6
    "Canada" = 82.5
    "China" = 65.5
    "Egypt" = 42.7
    "Ethiopia" = 23.1
    "France" = 78.8
    "Germany" = 81.9
    "India" = 35.1
    "Indonesia" = 58.1
    "Japan" = 92.1
    "Kenya" = 31.6
    "Mexico" = 79.5
    "Niger" = 17.8
    "Nigeria" = 62.2
    "Russia" = 75.0
    "South Africa" = 63.6
    "United Kingdom" = 83.2
    "United States" = 80.1
  }

  regions {
    value = "Urban share"
    legendTitle = "Urban population, %"
  }
}
```

Blueprint Chart has three grids: `us-states-hex`, `eu-countries-tiles` and `world-countries-tiles`.

## Pick a projection that keeps areas honest

The Earth is round and the screen is flat, so every map distorts something. Mercator, the projection of most street maps, inflates places far from the equator. Greenland looks as large as Africa. Africa is about 14 times larger.

On a choropleth, a region that looks bigger seems to matter more. Use an **equal-area** projection, which keeps surfaces in proportion.

| Projection | Keeps areas | Good for |
| --- | --- | --- |
| `equal-earth` | Yes | World and continent choropleths. The default for the world |
| `albers-usa` | Yes, but Alaska is shrunk | The United States, with Alaska and Hawaii moved close |
| `natural-earth` | Roughly | A world map with a familiar look |
| `conic-conformal` | No, but close at the scale of Europe | Europe. The default for its regions |
| `conic-equal-area` | Yes | A single country. The default for the `gb:` basemaps |
| `mercator` | No | Cities and streets, where distortion is too small to see |
| `orthographic` | No | A globe, to show where a place is. Hides half of the world |

For a single small country, any of them will do.

## Choose the type of scale

| Your values | Scale | Example |
| --- | --- | --- |
| Go from low to high | `sequential`: light to dark | Unemployment rate |
| Go both ways from a meaningful middle | `diverging`: two colors around a neutral one | Change since 2000, distance to the average |
| Are names, not numbers | `categorical`: one color each | Party in the lead |

A diverging scale needs a real middle, such as zero, a target or the national average. Say what it is in the legend title.

```bpc
chart map {
  title = "Of these nine countries, only Poland became less urban"
  description = "Change in the urban share of the population, 2000 to 2023"
  source = "World Bank"
  colors = "#D4783A,#2563A0"
  center = "14,52"
  zoom = 3.2

  data {
    series = "Change"
    "France" = 2.3
    "Germany" = 1.8
    "Italy" = 2.3
    "Norway" = 7.0
    "Poland" = -1.8
    "Spain" = 3.9
    "Sweden" = 4.6
    "Ukraine" = 2.1
    "United Kingdom" = 3.4
  }

  regions {
    value = "Change"
    scale = "diverging"
    midpoint = 0
    steps = "custom"
    breaks = "0,2,4"
    legendTitle = "Percentage points"
  }
}
```

### How many colors

Use four to six. With more, readers cannot tell which shade of blue they are looking at. With two or three, you hide differences. For categories, stop at seven, as for [any chart](/handbook/color#key-rules).

## Decide where colors change

The same numbers can give different maps. What changes is where one color stops and the next begins.

Take nine towns with these rates: 1, 2, 2, 3, 4, 5, 14, 16, 50. With three colors:

| Method | `steps` | Groups | The story it tells |
| --- | --- | --- | --- |
| Equal intervals | `quantize` | Eight towns share the first color, none gets the second, one town gets the third | One place is extreme |
| Quantiles | `quantile` | Three towns in each group | Who is in the top third |
| Natural breaks | `natural` | The six lowest towns, then 14 and 16, then 50 | Which places resemble each other |
| Your own | `custom` | Cuts at `breaks` | Who is above a limit that matters |

- **Quantiles** are the default. They always give a varied map. But two almost equal towns can get different colors, and here 14 and 50 share one.
- **Equal intervals** are the easiest to explain. One extreme value can leave the rest of the map in a single color.
- **Natural breaks** follow the data. The limits are not round, and they change when the data does. Avoid them to compare two maps.
- **Your own breaks** are best when a limit means something, such as a legal threshold. They also keep colors comparable across scenes and dates.

Try at least two methods. If the story changes, it depends on your cuts, not on the data. Tell readers, or find a stronger angle.

`steps = "continuous"` uses a smooth gradient. It shows trends well, but makes single values hard to read.

## Show missing data

A region without data is not a region with zero. Blueprint Chart colors it in a hatched grey and adds "No data" to the legend. Keep both.

- Do not use a pale shade of your scale as `noDataColor`: it would read as "low".
- Say why the data is missing in the `note`: not collected, not published, not reliable.
- When too many regions are grey, zoom in on the ones you know, or do not publish a map.
- Mark estimates with a [pattern](/charts/map#patterns).

## Make colors work for everyone

- Go from light to dark, not only from one hue to another. The map then survives a black and white print.
- Avoid red against green. Blue against orange works for nearly everyone.
- Do not rely on color alone. Add labels, patterns or an annotation for the regions you talk about.
- Check the map with the color vision simulation of the editor.

Each region, symbol and marker can be reached with the keyboard and is read aloud with its value. See [Accessibility](/guide/accessibility#maps).

## Label and annotate

- Label the places your text mentions. Not all of them.
- Use one or two [annotations](/handbook/annotations) to state the finding: "Niger: 18%, the lowest".
- Name neighbors, seas or cities when readers may not know the area.
- Write the unit in the legend title.

## Help readers find the place

A **locator map** shows where something happened. It has no data, only context.

1. Show something readers know, such as a border or a large city.
2. Mark the place with a single marker in a strong color.
3. Add an inset with a wider view.
4. Add a scale bar, so that readers can judge distances.

```bpc
chart map {
  title = "Agadez lies on the edge of the Sahara, in the north of Niger"
  center = "8.5,16"
  zoom = 4.6
  scaleBar = true

  area "Niger" {
    fill = "#D4A63A"
    opacity = 0.3
  }

  marker "Agadez" {
    at = "7.99,16.97"
    style = "pin"
    color = "#C94044"
  }
  marker "Niamey" {
    at = "2.11,13.51"
    color = "#555555"
    size = 4
  }

  inset {
    basemap = "continents"
    fit = "Africa"
    position = "top-right"
    size = 20
  }
}
```

Disputed borders and place names are editorial choices. Check that the basemap follows the rules of your newsroom.

### Tilt and buildings

This handbook says [no 3D](/handbook/index#the-shape-of-a-good-chart), and that holds for maps that show values. A tilted choropleth shrinks the regions at the back. Use `tilt` and `buildings` only to set a scene, for example to show a neighborhood, and never on a map readers have to compare values on.

## Move with a purpose

[Scenes](/guide/scenes#move-a-map) can fly from the world to a street. Movement is worth it when it answers "where is this?" or "what changed?".

- One idea per scene: a new place, or new data. Not both at once.
- Keep the same breaks when the data changes, or a new color may only mean new cuts.
- Do not zoom in and out several times. It makes some readers feel sick.
- Never hide the finding behind the animation. The first and last scenes must make sense alone.

Readers who ask their system for less motion get the same scenes without the flight.

## Checklist

1. Would a bar chart be clearer?
2. Are colored values rates, not totals?
3. Is the projection equal-area for a world choropleth?
4. Does the story survive another way of cutting colors?
5. Is missing data grey and explained?
6. Does the legend title give the unit?
7. Can you read the map in grey, and on a phone?

## See also

- [Map chart](/charts/map)
- [Color and palettes](/handbook/color)
- [Choosing the right chart](/handbook/choosing)
- [Maps reference](/reference/dsl/maps)
