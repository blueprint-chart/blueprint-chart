import { parse } from './dsl/parser'
import type { ChartNode, PropertyNode } from './dsl/types'

import letterFrequencyBpc from './samples/letter-frequency.bpc?raw'
import co2EmissionsBpc from './samples/co2-emissions.bpc?raw'
import spokenLanguagesBpc from './samples/spoken-languages.bpc?raw'
import quarterlyRevenueBpc from './samples/quarterly-revenue.bpc?raw'
import medalCountBpc from './samples/medal-count.bpc?raw'
import temperatureAnomalyBpc from './samples/temperature-anomaly.bpc?raw'
import bitcoinPriceBpc from './samples/bitcoin-price.bpc?raw'
import unemploymentRatesBpc from './samples/unemployment-rates.bpc?raw'
import worldPopulationBpc from './samples/world-population.bpc?raw'
import coffeeProductionBpc from './samples/coffee-production.bpc?raw'
import browserMarketBpc from './samples/browser-market.bpc?raw'
import stockPriceAreaBpc from './samples/stock-price-area.bpc?raw'
import energyMixStackedAreaBpc from './samples/energy-mix-stacked-area.bpc?raw'
import quarterlyStackedColumnsBpc from './samples/quarterly-stacked-columns.bpc?raw'
import populationStackedBarBpc from './samples/population-stacked-bar.bpc?raw'
import farmCompassBpc from './samples/farm-compass.bpc?raw'
import co2EmissionsStoryBpc from './samples/co2-emissions-story.bpc?raw'
import electionPollsBpc from './samples/election-polls.bpc?raw'
import renewableCapacityBpc from './samples/renewable-capacity.bpc?raw'
import lifeExpectancyWealthBpc from './samples/life-expectancy-wealth.bpc?raw'
import lifeExpectancyGainsBpc from './samples/life-expectancy-gains.bpc?raw'
import householdIncomeChangeBpc from './samples/household-income-change.bpc?raw'
import natoDefenceSpendingBpc from './samples/nato-defence-spending.bpc?raw'
import electionMarginBpc from './samples/election-margin.bpc?raw'
import worldLifeExpectancyBpc from './samples/world-life-expectancy.bpc?raw'
import usCountyUnemploymentBpc from './samples/us-county-unemployment.bpc?raw'
import earthquakesSymbolsBpc from './samples/earthquakes-symbols.bpc?raw'
import parisLocatorBpc from './samples/paris-locator.bpc?raw'
import europeCombinedBpc from './samples/europe-combined.bpc?raw'
import sahelStoryBpc from './samples/sahel-story.bpc?raw'

export interface ChartSample {
  id: string
  title: string
  description: string
  chartType: string
  tsvData: string
  serializedData: string
  dsl: string
}

function getProp(ast: ChartNode, key: string): string {
  const prop = ast.properties.find((p: PropertyNode) => p.key === key)
  return prop ? String(prop.value) : ''
}

function extractTsv(ast: ChartNode): string {
  if (!ast.data) {
    return ''
  }
  const entries = ast.data.entries
  const seriesEntry = entries.find((e: PropertyNode) => e.key === 'series' && !e.quotedKey)

  if (seriesEntry) {
    const seriesNames = String(seriesEntry.value).split(',')
    const header = ['category', ...seriesNames].join('\t')
    const rows = entries
      .filter((e: PropertyNode) => !(e.key === 'series' && !e.quotedKey))
      .map((e: PropertyNode) => {
        const values = String(e.value).split(',')
        return [e.key, ...values].join('\t')
      })
    return [header, ...rows].join('\n')
  }

  const header = ['label', 'value'].join('\t')
  const rows = entries.map((e: PropertyNode) => [e.key, String(e.value)].join('\t'))
  return [header, ...rows].join('\n')
}

function extractSerialized(ast: ChartNode): string {
  if (!ast.data) {
    return ''
  }
  const entries = ast.data.entries
  const seriesEntry = entries.find((e: PropertyNode) => e.key === 'series' && !e.quotedKey)

  if (seriesEntry) {
    const header = `series = "${String(seriesEntry.value)}"`
    const rows = entries
      .filter((e: PropertyNode) => !(e.key === 'series' && !e.quotedKey))
      .map((e: PropertyNode) => `"${e.key}" = "${String(e.value)}"`)
    return [header, ...rows].join('\n')
  }

  return entries
    .map((e: PropertyNode) => `"${e.key}" = ${String(e.value)}`)
    .join('\n')
}

function buildSample(id: string, dsl: string): ChartSample {
  const ast = parse(dsl)
  return {
    id,
    title: getProp(ast, 'title'),
    description: getProp(ast, 'description'),
    chartType: ast.chartType,
    tsvData: extractTsv(ast),
    serializedData: extractSerialized(ast),
    dsl,
  }
}

export const samples: ChartSample[] = [
  // Bar Vertical
  buildSample('letter-frequency', letterFrequencyBpc),
  buildSample('co2-emissions', co2EmissionsBpc),
  buildSample('coffee-production', coffeeProductionBpc),
  buildSample('household-income-change', householdIncomeChangeBpc),
  // Bar Horizontal
  buildSample('spoken-languages', spokenLanguagesBpc),
  buildSample('nato-defence-spending', natoDefenceSpendingBpc),
  // Bar Multi
  buildSample('quarterly-revenue', quarterlyRevenueBpc),
  buildSample('medal-count', medalCountBpc),
  buildSample('election-margin', electionMarginBpc),
  // Line
  buildSample('temperature-anomaly', temperatureAnomalyBpc),
  buildSample('bitcoin-price', bitcoinPriceBpc),
  // Line Multi
  buildSample('unemployment-rates', unemploymentRatesBpc),
  // Donut
  buildSample('browser-market', browserMarketBpc),
  // Pie
  buildSample('world-population', worldPopulationBpc),
  // Area
  buildSample('stock-price-area', stockPriceAreaBpc),
  // Area Stacked
  buildSample('energy-mix-stacked-area', energyMixStackedAreaBpc),
  // Column Stacked
  buildSample('quarterly-stacked-columns', quarterlyStackedColumnsBpc),
  // Bar Stacked
  buildSample('population-stacked-bar', populationStackedBarBpc),
  // Bar Grouped
  buildSample('renewable-capacity', renewableCapacityBpc),
  // Story (multi-scene)
  buildSample('farm-compass', farmCompassBpc),
  buildSample('co2-emissions-story', co2EmissionsStoryBpc),
  // Scatter
  buildSample('life-expectancy-wealth', lifeExpectancyWealthBpc),
  // Dot plot
  buildSample('election-polls', electionPollsBpc),
  buildSample('life-expectancy-gains', lifeExpectancyGainsBpc),
  // Map
  buildSample('world-life-expectancy', worldLifeExpectancyBpc),
  buildSample('us-county-unemployment', usCountyUnemploymentBpc),
  buildSample('earthquakes-symbols', earthquakesSymbolsBpc),
  buildSample('paris-locator', parisLocatorBpc),
  buildSample('europe-combined', europeCombinedBpc),
  buildSample('sahel-story', sahelStoryBpc),
]
