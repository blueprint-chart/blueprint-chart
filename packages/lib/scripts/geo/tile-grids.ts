export interface TileCell {
  id: string
  col: number
  row: number
}

const EMPTY_CELL = '.'

/** One line per row, one word per column. */
function readGrid(drawing: string): TileCell[] {
  const lines = drawing.trim().split('\n')
  return lines.flatMap((line, row) => {
    const words = line.trim().split(/\s+/)
    const cells = words.map((id, col) => ({ id, col, row }))
    return cells.filter(({ id }) => id !== EMPTY_CELL)
  })
}

/** By postal code. Odd rows sit half a hexagon to the right. */
export const US_STATES = readGrid(`
  AK .  .  .  .  .  .  .  .  .  .  ME
  .  .  .  .  .  .  .  .  .  VT NH .
  .  WA MT ND MN WI .  MI .  NY MA RI
  OR ID WY SD IA IL IN OH PA NJ CT .
  CA NV UT CO NE MO KY WV VA MD DE .
  .  AZ NM KS AR TN NC SC DC .  .  .
  .  .  .  OK LA MS AL GA .  .  .  .
  HI .  TX .  .  .  .  FL .  .  .  .
`)

/** By NUTS code. */
export const EU_COUNTRIES = readGrid(`
  IS .  .  .  NO SE FI .
  .  .  .  .  .  .  EE .
  IE UK .  .  DK .  LV .
  .  .  BE NL DE PL LT .
  .  FR LU LI AT CZ SK .
  PT ES .  CH SI HU RO .
  .  .  .  IT HR RS BG TR
  .  .  .  .  ME MK .  .
  .  .  .  MT AL EL .  CY
`)

/** By region id of the world countries basemap. */
export const WORLD_COUNTRIES = readGrid(`
  .   .   .   .   .   .   .   GRL .   .   ISL .   .   .   NOR SWE FIN .   .   .   .   .   .   .   .   .   .   .   .   .
  .   CAN .   .   .   .   .   .   .   .   .   .   .   .   DNK .   EST .   .   .   .   .   .   .   .   .   .   .   .   .
  .   USA .   .   .   .   .   .   .   .   IRL GBR .   NLD DEU POL LVA .   RUS .   .   .   .   .   .   .   .   .   .   .
  .   MEX .   .   .   .   .   .   .   .   .   BEL LUX LIE CZE SVK LTU BLR .   .   .   .   .   .   .   .   .   .   .   .
  .   GTM BLZ .   CUB BHS .   .   .   .   .   AND FRA CHE AUT HUN ROU UKR .   .   KAZ .   .   .   .   .   .   .   .   .
  .   SLV HND .   JAM HTI DOM PRI .   .   PRT ESP MCO ITA SVN HRV SRB MDA .   .   UZB KGZ .   MNG .   PRK .   .   .   .
  .   .   NIC .   .   .   KNA ATG DMA .   .   .   VAT SMR MNE BIH KOS BGR GEO AZE TKM TJK .   CHN .   KOR .   JPN .   .
  .   .   CRI PAN .   TTO GRD VCT LCA BRB .   .   .   MLT ALB MKD GRC TUR ARM IRN AFG PAK NPL BTN .   HKG TWN .   .   .
  .   .   .   COL VEN GUY SUR .   .   .   .   .   .   .   .   .   CYP CYN SYR IRQ KWT BHR IND BGD MMR LAO VNM .   .   MHL
  .   .   ECU PER BOL BRA .   .   .   .   .   MAR DZA TUN LBY EGY ISR LBN JOR SAU QAT ARE LKA .   THA KHM .   PHL .   NRU
  .   .   .   CHL PRY .   .   .   CPV .   ESH MRT MLI NER TCD SDN ERI PSE .   YEM OMN MDV .   .   MYS BRN .   PLW FSM KIR
  .   .   .   .   ARG URY .   .   GMB SEN GIN BFA TGO BEN NGA CAF SSD ETH DJI .   .   .   .   .   SGP IDN TLS PNG SLB TUV
  .   .   .   .   .   FLK .   .   GNB SLE LBR CIV GHA .   CMR COD UGA KEN SOL .   SYC .   .   .   .   .   AUS VUT FJI WSM
  .   .   .   .   .   .   .   .   .   .   .   .   STP GNQ COG RWA BDI TZA SOM .   .   .   .   .   .   .   .   .   NCL TON
  .   .   .   .   .   .   .   .   .   .   .   .   .   GAB AGO ZMB MWI MOZ COM .   .   .   .   .   .   .   .   .   NZL .
  .   .   .   .   .   .   .   .   .   .   .   .   .   .   NAM BWA ZWE .   MDG MUS .   .   .   .   .   .   .   .   .   .
  .   .   .   .   .   .   .   .   .   .   .   .   .   .   .   ZAF SWZ .   .   .   ATF .   .   .   .   .   .   .   .   .
  .   .   .   .   .   .   .   .   .   .   .   .   .   .   .   LSO .   .   .   .   .   .   .   .   .   .   .   .   .   .
  .   .   .   .   .   .   .   .   .   .   .   .   ATA .   .   .   .   .   .   .   .   .   .   .   .   .   .   .   .   .
`)
