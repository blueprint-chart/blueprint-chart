---
title: Maps in your site
bpcBrandDefault: false
---

# Maps in your site

> Where map files come from, which online services a map calls, what happens when one is down, and what you must credit.

This page is for people who add charts to a website. To make a map, start with the [map chart page](/charts/map).

## Quickstart

A map renders like any other chart:

```bpc
chart map {
  crop = "data"
  data {
    "Mali" = 31.0
    "Niger" = 17.8
    "Burkina Faso" = 27.8
  }
  regions { legendTitle = "Urban population, %" }
}
```

```ts
import { render } from '@blueprint-chart/lib'

const chart = await render(bpc)
chart.mount('#map')
```

The map first shows "Loading map…", then draws itself again once its files arrive.

## Geometry files

Shapes are not part of the JavaScript bundle. They are JSON files in the `geo/` directory of the `@blueprint-chart/lib` package. A map only downloads the ones it uses, and only once per page.

| File | Used by | Size, before compression |
| --- | --- | --- |
| `world-countries.json` | `world-countries`, and insets by default | 122 KB |
| `continents.json` | `continents` | 57 KB |
| `us-states.json` | `us-states` | 113 KB |
| `us-counties.json` | `us-counties` | 849 KB |
| `nuts-0.json`, `nuts-1.json`, `nuts-2.json` | European basemaps | 60, 88 and 138 KB |
| `us-states-hex.json`, `eu-countries-tiles.json`, `world-countries-tiles.json` | Tile grids | 11, 7 and 34 KB |
| `gazetteer.json` | Symbols placed by city name | 1.6 MB |
| `catalog.json` | The list of hosted geographies, for a basemap picker | 63 KB |

The gazetteer is by far the largest. If your readers are on phones, place symbols with coordinates (`at = "lonlat"`) instead of names.

### In the browser

By default, the files come from the jsDelivr CDN. To serve them yourself, copy the directory and set `assetBase`:

```bash
cp -r node_modules/@blueprint-chart/lib/geo public/geo
```

```ts
import { configureMapSources } from '@blueprint-chart/lib'

configureMapSources({ assetBase: 'https://example.com/geo/' })
```

Call it once, before the first render. Keep the final slash. When you update the package, copy the files again.

The default address holds the version of the package you use, so a new release never changes the files of a published map.

### In Node

`render()` reads the files from the installed package. Core basemaps and city names therefore work **offline**, with no setup: `toSvg()`, `toHtml()` and `toPng()` wait for the files before they answer.

Hosted geographies, tiles and relief still need the network. They come from the addresses you set with [`configureMapSources`](#host-them-yourself), as in a browser. Only `assetBase` is not used in Node, because its files are read from the package.

### Uploaded geometry

A chart can carry its own shapes in a [`geometry`](/reference/dsl/maps#geometry) block. It then needs no download. `importGeometry` turns a GeoJSON or TopoJSON file into the text of that block:

```ts
import { importGeometry } from '@blueprint-chart/lib'

const { topojson, warnings } = importGeometry(fileText)
```

It simplifies the shapes until they fit in 200 KB (change this with `maxBytes`). It throws a `GeometryImportError` when the file cannot be read, or when its coordinates are not longitudes and latitudes.

## Remote services

A basic map only needs its geometry file. The other services are called when the chart asks for them. All are free, and none needs a key. The browser of your reader contacts them directly, so they can see its IP address. They never receive your chart data.

| Service | Called for | `configureMapSources` key | Default address |
| --- | --- | --- | --- |
| jsDelivr | Core basemaps, city names | `assetBase` | `https://cdn.jsdelivr.net/npm/@blueprint-chart/lib@<version>/geo/` |
| geoBoundaries | `basemap = "gb:FRA-ADM1"` | `catalogTemplate` | `https://www.geoboundaries.org/data/snapshots/…/geoBoundaries-{iso3}-ADM{level}_simplified.topojson` |
| OpenFreeMap | `tiles`, `buildings` | `tileJsonUrl` | `https://tiles.openfreemap.org/planet` |
| AWS terrain tiles | `relief` | `reliefTemplate` | `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png` |
| Photon | Place search, in the editor only | None, see [below](#place-search-in-the-editor) | `https://photon.komoot.io/api/` |

The full geoBoundaries address names a fixed snapshot, so borders do not change under a published chart.

### When a service is down

A failure never breaks the page. The map draws what it has and explains the rest in a short notice.

| Service | What readers see |
| --- | --- |
| jsDelivr | Could not load the map "World countries", with a "Try again" button. No map, but the title, source and frame stay. For city names, "Could not load gazetteer.json": only the symbols are missing |
| geoBoundaries | Could not load the map "France, level 1 (ADM1)", with a "Try again" button. No map, but the frame stays. For a code that does not exist, Unknown basemap "gb:XXX-ADM1" |
| OpenFreeMap | "Detailed basemap unavailable" and "Reload the page to try again", or "Some map tiles could not be loaded". Regions, symbols and markers still show |
| AWS terrain tiles | "Some relief tiles could not be loaded". The rest of the map still shows |
| Photon | The search fails. Authors can still type coordinates or click on the map |

A service that sends nothing for 20 seconds counts as down, even in the middle of a file.

A failed file is only asked for again with the "Try again" button, or when the page is reloaded. To offer a button of your own, call `retryMap`:

```ts
import { retryMap } from '@blueprint-chart/lib'

retryMap(container)
```

Thumbnails and exported images have no button.

None of these free services promises to be always up. For an election night or a front page, host the files yourself or publish a PNG or SVG made ahead of time.

### Licences

::: warning Check before you publish
Terms change, and this table is a summary, not legal advice. Follow the links for the current terms.
:::

| Data | Where it is used | Licence |
| --- | --- | --- |
| [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) | `world-countries`, `continents` | Public domain |
| US Census Bureau | `us-states`, `us-counties` | Public domain |
| [Eurostat, © EuroGeographics](https://ec.europa.eu/eurostat/web/gisco/geodata) | `nuts-0`, `nuts-1`, `nuts-2` | Free with credit for **non-commercial** use. Ask EuroGeographics about commercial use |
| Blueprint Chart | Tile grids | MIT |
| [GeoNames](https://www.geonames.org/) | City names | CC BY 4.0: credit required |
| [geoBoundaries](https://www.geoboundaries.org/) | `gb:` basemaps | CC BY 4.0: credit required. Check the terms of each country you use, as they may differ |
| [OpenFreeMap](https://openfreemap.org/), with [OpenStreetMap](https://www.openstreetmap.org/copyright) data | `tiles`, `buildings` | ODbL for the data: credit required |
| [AWS terrain tiles](https://registry.opendata.aws/terrain-tiles/) | `relief` | Several open sources, each with its own credit |
| [Photon](https://photon.komoot.io/), with OpenStreetMap data | Place search in the editor | ODbL for the data. The public server is for fair use only |

The package has the same list for its own files, in `geo/LICENSE.md`. The editor also shows "Non-commercial use only" on the `nuts-` basemaps.

### Host them yourself

```ts
configureMapSources({
  assetBase: 'https://example.com/geo/',
  catalogTemplate: 'https://example.com/boundaries/{iso3}-{level}.topojson',
  tileJsonUrl: 'https://example.com/tiles.json',
  tileAttribution: '© OpenMapTiles © OpenStreetMap contributors',
  reliefTemplate: 'https://example.com/relief/{z}/{x}/{y}.png',
  reliefAttribution: 'Your elevation source',
})
```

Only set the keys you need. Each service must allow your site to read it (CORS headers), and match a format:

- **`catalogTemplate`**: TopoJSON files with the `shapeID`, `shapeName` and `shapeISO` properties, as geoBoundaries publishes them.
- **`tileJsonUrl`**: a TileJSON file that points to vector tiles in the OpenMapTiles schema.
- **`reliefTemplate`**: PNG elevation tiles in the terrarium encoding.

#### In script-tag embeds

With the [script-tag embed](/guide/embed), write the same keys as JSON in a `data-map-sources` attribute. Put it on `<body>` for every chart of the page, or on one chart's `<script>` tag:

```html
<body data-map-sources='{
  "assetBase": "https://example.com/geo/",
  "tileJsonUrl": "https://example.com/tiles.json",
  "tileAttribution": "© OpenMapTiles © OpenStreetMap contributors"
}'>
```

When several attributes surround a chart, only the closest one counts. Write full addresses, starting with `https://`.

::: warning Allow every origin
These charts render in a sandboxed frame, which has no origin of its own. Your files need the `Access-Control-Allow-Origin: *` header, even when they are on the same site as the page.
:::

If your site has a content security policy, allow the services you use in `connect-src`. Relief also needs `data:` in `img-src`.

### Place search in the editor

The editor searches places with Photon. If you host the editor, set `placeSearchUrl` in its `config.json`:

```json
{ "placeSearchUrl": "https://example.com/photon/api/" }
```

What authors type in the search box is sent to this service. Tell them, or host your own, if they work on sensitive stories. Coordinates typed there are not sent.

## Attribution

Most of these sources must be credited. The map does it for you: it adds a line such as "Map: Natural Earth, GeoNames" after your `source`, in the footer.

You have to write the credit yourself when:

- you render without a frame (`frame: false`)
- you upload your own geometry: add its origin to `source`
- you change `tileJsonUrl` or `reliefTemplate`: set `tileAttribution` or `reliefAttribution` too

## Bundle size

Maps are part of the main package, with no separate import. The script-tag runtime comes in two files:

| File | Size | With gzip | Loaded by |
| --- | --- | --- | --- |
| `lib.iife.js` | 513 KB | 160 KB | The page, and the frame of every chart without a map |
| `lib.maps.iife.js` | 733 KB | 240 KB | The frame of a chart with a map, in any of its scenes |

The second file draws every chart type. If all the charts of your page are maps, use it in your script tag, and the page loads nothing else.

No geometry is included in these files, and each has a size limit: checks in our build make sure of both. A page without a map downloads no map file.

## Follow the reader

With `interactive = true`, readers can move the map without losing the scroll of the page:

- With a mouse, they drag the map, and zoom with ctrl + scroll. The wheel alone scrolls the page.
- On a touch screen, two fingers move and zoom the map. One finger scrolls the page.

A short hint on the map says so when it is needed. Each move sends a `bc:mapview` event from the chart container. A drag or a zoom may send one more at its end, once the map is drawn again:

```ts
import { MAP_VIEW_EVENT, setReaderView } from '@blueprint-chart/lib'

container.addEventListener(MAP_VIEW_EVENT, (event) => {
  const { center, zoom, source } = (event as CustomEvent).detail
  console.log(center, zoom, source) // source is 'reader' or 'reset'
})

setReaderView(container, { center: [2.35, 48.85], zoom: 10 })
setReaderView(container, undefined) // back to the view of the chart
```

## See also

- [Maps reference](/reference/dsl/maps)
- [Map functions in the API reference](/reference/api/#maps)
- [Rendering in code](/guide/rendering)
- [Embedding charts](/guide/embed)
